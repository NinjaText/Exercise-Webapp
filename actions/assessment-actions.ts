"use server";

import { activeCallerOnly } from "@/lib/auth/active-user";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { assessmentValueError, createAssessmentSchema, updateAssessmentSchema } from "@/lib/validators/assessment";
import * as outcomeService from "@/lib/services/outcome.service";
import { getClientIdsForTrainer } from "@/lib/services/client.service";
import { logUserAudit, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import { ASSESSMENT_TYPES } from "@/lib/utils/constants";

export async function createAssessmentAction(input: {
  clientId?: string;
  assessmentType: string;
  value: number;
  unit: string;
  notes?: string;
}) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  // Clients always record for themselves; trainers must supply a clientId
  if (dbUser.role === "TRAINER" && !input.clientId) {
    return { success: false as const, error: "Please select a client" };
  }
  if (dbUser.role === "TRAINER" && input.clientId) {
    const clientIds = await getClientIdsForTrainer(dbUser.id);
    if (!clientIds.includes(input.clientId)) {
      return { success: false as const, error: "Unauthorized" };
    }
  }
  const resolvedClientId =
    dbUser.role === "CLIENT" ? dbUser.id : (input.clientId ?? "");

  const parsed = createAssessmentSchema.safeParse({
    ...input,
    clientId: resolvedClientId,
  });
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  try {
    const assessment = await outcomeService.recordAssessment({
      clientId: parsed.data.clientId,
      assessedById: dbUser.role === "TRAINER" ? dbUser.id : undefined,
      assessmentType: parsed.data.assessmentType,
      value: parsed.data.value,
      unit: parsed.data.unit,
      notes: parsed.data.notes,
    });

    await logUserAudit(dbUser, () => ({
      action: AUDIT_ACTIONS.ASSESSMENT_RECORDED,
      targetType: "Assessment",
      targetId: assessment.id,
      targetLabel:
        ASSESSMENT_TYPES.find((t) => t.value === parsed.data.assessmentType)?.label ?? parsed.data.assessmentType,
      metadata: { clientId: parsed.data.clientId, value: parsed.data.value, unit: parsed.data.unit },
    }));
    revalidatePath("/assessments");
    return { success: true as const, data: assessment };
  } catch (error) {
    console.error("Failed to create assessment:", error);
    return { success: false as const, error: "Failed to record assessment" };
  }
}

/**
 * The caller's right to touch one assessment row: a client's own
 * self-recorded measurement (never one their trainer recorded), or a trainer's
 * record for one of their clients. Null when neither holds (or the row is
 * gone), so the actions answer the same "not found" either way.
 */
async function getEditableAssessment(assessmentId: string) {
  const { userId } = await auth();
  if (!userId) return null;
  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return null;

  const assessment = await outcomeService.getAssessmentById(assessmentId);
  if (!assessment) return null;

  if (dbUser.role === "CLIENT") {
    const selfRecorded = !assessment.assessedById || assessment.assessedById === dbUser.id;
    return assessment.clientId === dbUser.id && selfRecorded ? assessment : null;
  }
  const clientIds = await getClientIdsForTrainer(dbUser.id);
  return clientIds.includes(assessment.clientId) ? assessment : null;
}

export async function updateAssessmentAction(
  assessmentId: string,
  input: { value: number; notes?: string }
) {
  const assessment = await getEditableAssessment(assessmentId);
  if (!assessment) return { success: false as const, error: "Assessment not found" };

  const parsed = updateAssessmentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }
  // Same bounds as creation, for the row's (unchangeable) type.
  const rangeError = assessmentValueError(assessment.assessmentType, parsed.data.value);
  if (rangeError) return { success: false as const, error: rangeError };

  try {
    const updated = await outcomeService.updateAssessment(assessmentId, {
      value: parsed.data.value,
      notes: parsed.data.notes?.trim() ? parsed.data.notes.trim() : null,
    });
    revalidatePath("/assessments");
    revalidatePath(`/clients/${assessment.clientId}`);
    return { success: true as const, data: updated };
  } catch (error) {
    console.error("Failed to update assessment:", error);
    return { success: false as const, error: "Failed to update assessment" };
  }
}

export async function deleteAssessmentAction(assessmentId: string) {
  const assessment = await getEditableAssessment(assessmentId);
  if (!assessment) return { success: false as const, error: "Assessment not found" };

  try {
    await outcomeService.deleteAssessment(assessmentId);
    revalidatePath("/assessments");
    revalidatePath(`/clients/${assessment.clientId}`);
    return { success: true as const };
  } catch (error) {
    console.error("Failed to delete assessment:", error);
    return { success: false as const, error: "Failed to delete assessment" };
  }
}
