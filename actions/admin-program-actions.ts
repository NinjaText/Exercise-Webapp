"use server";

import { requireSuperAdmin } from "@/lib/current-user";
import * as programService from "@/lib/services/program.service";
import { updateProgramSchema, assignProgramSchema } from "@/lib/validators/program";
import type { UpdateProgramInput } from "@/lib/validators/program";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { logAudit, diffFields, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import { getProgramSchedulingType } from "@/lib/utils/program-scheduling";

export async function updateAdminProgramAction(
  programId: string,
  input: UpdateProgramInput
) {
  const admin = await requireSuperAdmin();

  const existing = await prisma.program.findUnique({
    where: { id: programId },
    select: {
      isGlobal: true,
      name: true,
      description: true,
      status: true,
      clientId: true,
      startDate: true,
      schedulingType: true,
      trainer: { select: { clerkOrgId: true } },
    },
  });
  if (!existing) {
    return { success: false as const, error: "Program not found" };
  }
  if (existing.isGlobal) {
    return {
      success: false as const,
      error: "Use the Global Programs section to edit this program",
    };
  }

  const parsed = updateProgramSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  // Same rule as the trainer-side updateProgramAction: a client's Scheduled
  // program needs a start date to date its sessions from.
  const nextSchedulingType = getProgramSchedulingType({
    schedulingType: parsed.data.schedulingType ?? existing.schedulingType,
  });
  const nextStartDate = parsed.data.startDate !== undefined ? parsed.data.startDate : existing.startDate;
  if (existing.clientId && nextSchedulingType === "SCHEDULED" && !nextStartDate) {
    return { success: false as const, error: "A start date is required for a scheduled program" };
  }

  try {
    const updated = await programService.updateProgram(programId, parsed.data);
    if (existing.clientId) await programService.syncClientProgramSessions(programId);
    const diff = diffFields(
      existing as unknown as Record<string, unknown>,
      parsed.data as unknown as Record<string, unknown>,
      ["name", "description", "status"]
    );
    await logAudit({
      actorId: admin.id,
      actorType: "SUPER_ADMIN",
      actorName: `${admin.firstName} ${admin.lastName}`,
      action: AUDIT_ACTIONS.PROGRAM_UPDATED,
      targetType: "Program",
      targetId: programId,
      targetLabel: updated.name,
      orgId: existing.trainer?.clerkOrgId ?? null,
      metadata: diff,
    });
    revalidatePath("/admin/programs");
    revalidatePath(`/admin/programs/${programId}`);
    return { success: true as const, data: updated };
  } catch (error) {
    console.error("Failed to update program (admin):", error);
    return { success: false as const, error: "Failed to update program" };
  }
}

/**
 * Permanently deletes a program on behalf of a super admin.
 *
 * `hardDeleteProgram` only accepts already-archived programs, so this archives
 * first and hard-deletes immediately after — giving the admin a single
 * one-click permanent delete while still running the sellable-package guard
 * that lives inside `hardDeleteProgram`.
 */
export async function deleteAdminProgramAction(programId: string) {
  const admin = await requireSuperAdmin();

  // Captured before the delete so the audit label/org survive the row removal.
  const existing = await prisma.program.findUnique({
    where: { id: programId },
    select: {
      name: true,
      status: true,
      isGlobal: true,
      trainer: { select: { clerkOrgId: true } },
    },
  });
  if (!existing) {
    return { success: false as const, error: "Program not found" };
  }
  if (existing.isGlobal) {
    return {
      success: false as const,
      error: "Use the Global Programs section to delete this program",
    };
  }

  try {
    await programService.deleteProgram(programId);
    await programService.hardDeleteProgram(programId);
    await logAudit({
      actorId: admin.id,
      actorType: "SUPER_ADMIN",
      actorName: `${admin.firstName} ${admin.lastName}`,
      action: AUDIT_ACTIONS.PROGRAM_HARD_DELETED,
      targetType: "Program",
      targetId: programId,
      targetLabel: existing.name,
      orgId: existing.trainer?.clerkOrgId ?? null,
    });
    revalidatePath("/admin/programs");
    revalidatePath(`/admin/programs/${programId}`);
    return { success: true as const };
  } catch (error) {
    console.error("Failed to permanently delete program (admin):", error);

    // The archive step may have already landed. If the hard delete was refused
    // the program must not be left silently archived, so put its status back.
    if (existing.status !== "ARCHIVED") {
      await prisma.program
        .updateMany({
          where: { id: programId, status: "ARCHIVED" },
          data: { status: existing.status },
        })
        .catch((restoreError) => {
          console.error("Failed to restore program status after failed delete:", restoreError);
        });
    }

    // Service-level guards (e.g. linked sellable package) are legitimate
    // reasons a program can't be deleted, so surface those verbatim.
    const message =
      error instanceof Error && error.message.startsWith("Cannot delete:")
        ? error.message
        : "Failed to permanently delete program";
    return { success: false as const, error: message };
  }
}

export async function assignAdminProgramAction(input: {
  programId: string;
  clientId: string;
  startDate?: string | null;
}) {
  const admin = await requireSuperAdmin();

  const parsed = assignProgramSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  const existing = await prisma.program.findUnique({
    where: { id: parsed.data.programId },
    select: { isGlobal: true, trainerId: true, schedulingType: true, name: true },
  });
  if (!existing) {
    return { success: false as const, error: "Program not found" };
  }
  if (existing.isGlobal) {
    return {
      success: false as const,
      error: "Use the Global Programs section to edit this program",
    };
  }
  if (!existing.trainerId) {
    return { success: false as const, error: "Program has no owning trainer" };
  }

  // The client must be a real CLIENT in the owning trainer's org — the id is
  // caller input, and assignProgram would otherwise attach a copy to any user.
  const [client, owner] = await Promise.all([
    prisma.user.findUnique({
      where: { id: parsed.data.clientId },
      select: { role: true, clerkOrgId: true, isActive: true },
    }),
    prisma.user.findUnique({ where: { id: existing.trainerId }, select: { clerkOrgId: true } }),
  ]);
  if (!client || client.role !== "CLIENT" || client.isActive === false) {
    return { success: false as const, error: "Client not found" };
  }
  if (!owner?.clerkOrgId || client.clerkOrgId !== owner.clerkOrgId) {
    return { success: false as const, error: "Client is not in this program's organization" };
  }

  // assignProgramSchema can't know the program's type, so the "is a start date
  // required" rule lives here: Scheduled programs need one, on-demand
  // Resources have no schedule at all.
  const isOnDemand = getProgramSchedulingType(existing) === "ON_DEMAND";
  if (!isOnDemand && !parsed.data.startDate) {
    return { success: false as const, error: "A start date is required" };
  }

  try {
    // Never mutate the source program in place — clone it so the original
    // (which may be a reusable template) stays assignable to other clients.
    // keepName: the client sees the program's real name, not "<name> (Copy)".
    const copy = await programService.duplicateProgram(
      parsed.data.programId,
      existing.trainerId,
      false,
      { keepName: true }
    );
    let result;
    try {
      result = isOnDemand
        ? await programService.assignOnDemandProgram(copy.id, parsed.data.clientId)
        : await programService.assignProgram(
            copy.id,
            parsed.data.clientId,
            new Date(parsed.data.startDate!)
          );
    } catch (error) {
      // Don't leave an unassigned clone in the trainer's library when the attach fails.
      await prisma.program.delete({ where: { id: copy.id } }).catch((cleanupError) => {
        console.error("Failed to delete orphaned program copy", copy.id, cleanupError);
      });
      throw error;
    }
    await logAudit({
      actorId: admin.id,
      actorType: "SUPER_ADMIN",
      actorName: `${admin.firstName} ${admin.lastName}`,
      action: AUDIT_ACTIONS.PROGRAM_ASSIGNED,
      targetType: "Program",
      targetId: copy.id,
      targetLabel: existing.name,
      orgId: null,
      metadata: {
        clientId: parsed.data.clientId,
        sourceProgramId: parsed.data.programId,
        trainerId: existing.trainerId,
        startDate: isOnDemand ? null : parsed.data.startDate,
      },
    });
    revalidatePath("/admin/programs");
    revalidatePath(`/admin/programs/${parsed.data.programId}`);
    revalidatePath(`/clients/${parsed.data.clientId}`);
    revalidatePath("/dashboard");
    return { success: true as const, data: result };
  } catch (error) {
    console.error("Failed to assign program (admin):", error);
    return { success: false as const, error: "Failed to assign program" };
  }
}
