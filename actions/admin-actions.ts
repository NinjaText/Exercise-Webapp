"use server";

import type { Prisma } from "@prisma/client";
import { clerkClient } from "@clerk/nextjs/server";
import { requireSuperAdmin } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { logAudit, deriveActorType, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import {
  findDeletionBlockers,
  deleteUserData,
  cancelTrainerBillingForDeletion,
} from "@/lib/services/user-deletion.service";
import { cancelMemberBillingForDeletion } from "@/lib/services/member-billing.service";
import { grantFreeAccess, revokeFreeAccess } from "@/lib/billing/free-access";

async function logUserAction(
  action: string,
  admin: { id: string; firstName: string; lastName: string; email: string; role: "TRAINER" | "CLIENT" },
  userId: string,
  prefetchedTarget?: { firstName: string; lastName: string; clerkOrgId: string | null } | null
) {
  try {
    const target = prefetchedTarget !== undefined
      ? prefetchedTarget
      : await prisma.user.findUnique({ where: { id: userId } });
    await logAudit({
      actorId: admin.id,
      actorType: deriveActorType(admin),
      actorName: `${admin.firstName} ${admin.lastName}`,
      action,
      targetType: "User",
      targetId: userId,
      targetLabel: target ? `${target.firstName} ${target.lastName}` : undefined,
      orgId: target?.clerkOrgId ?? null,
    });
  } catch (e) {
    // Audit logging is additive only — a failure here must never affect the
    // outcome reported by the caller's business action.
    console.error("logUserAction failed", e);
  }
}

const HOUSE_COACH_ERROR = "This is a club's built-in coach account; manage the club instead.";

/** A club's house coach is managed through its club, never from the user tools. */
async function isHouseCoach(userId: string): Promise<boolean> {
  return !!(await prisma.organization.findFirst({ where: { houseCoachUserId: userId }, select: { id: true } }));
}

export async function archiveUserAction(userId: string) {
  try {
    const admin = await requireSuperAdmin();
    if (await isHouseCoach(userId)) return { success: false as const, error: HOUSE_COACH_ERROR };
    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    await logUserAction(AUDIT_ACTIONS.USER_DEACTIVATED, admin, userId);
    revalidatePath("/admin/users");
    return { success: true as const };
  } catch (e) {
    return { success: false as const, error: String(e) };
  }
}

export async function restoreUserAction(userId: string) {
  try {
    const admin = await requireSuperAdmin();
    await prisma.user.update({ where: { id: userId }, data: { isActive: true } });
    await logUserAction(AUDIT_ACTIONS.USER_REACTIVATED, admin, userId);
    revalidatePath("/admin/users");
    return { success: true as const };
  } catch (e) {
    return { success: false as const, error: String(e) };
  }
}

/**
 * Complimentary access: the user is never billed by MIA. Any live trainer
 * plan / club membership in Stripe is set to end without renewing (a trial
 * just ends, uncharged). See lib/billing/free-access.ts.
 */
export async function grantFreeAccessAction(userId: string, note: string) {
  try {
    const admin = await requireSuperAdmin();
    const { stoppedSubscriptions } = await grantFreeAccess(userId, note.slice(0, 200));
    await logUserAction(AUDIT_ACTIONS.USER_FREE_ACCESS_GRANTED, admin, userId);
    revalidatePath("/admin/users");
    return { success: true as const, stoppedSubscriptions };
  } catch (e) {
    console.error("grantFreeAccessAction failed", e);
    return { success: false as const, error: "Couldn't update their Stripe subscription, so free access wasn't given. Try again." };
  }
}

export async function revokeFreeAccessAction(userId: string) {
  try {
    const admin = await requireSuperAdmin();
    await revokeFreeAccess(userId);
    await logUserAction(AUDIT_ACTIONS.USER_FREE_ACCESS_REVOKED, admin, userId);
    revalidatePath("/admin/users");
    return { success: true as const };
  } catch (e) {
    return { success: false as const, error: String(e) };
  }
}

export async function deleteUserAction(userId: string) {
  try {
    const admin = await requireSuperAdmin();
    if (await isHouseCoach(userId)) return { success: false as const, error: HOUSE_COACH_ERROR };

    // Captured before the delete so the audit label/org are still available
    // afterward (the row will be gone). A lookup failure here degrades to no
    // label rather than blocking the delete.
    const target = await prisma.user
      .findUnique({ where: { id: userId } })
      .catch((error) => {
        console.error("Failed to fetch existing user for audit label:", error);
        return null;
      });

    const blockers = await findDeletionBlockers(userId, { includeActiveClients: false });
    if (blockers.length > 0) {
      return { success: false as const, error: `Cannot delete: ${blockers[0].message}` };
    }

    // Stop billing first — the rows `deleteUserData` removes hold the only
    // subscription ids. Trainers: platform plan. Club members: membership +
    // coaching. Each is a no-op when there is none. A Stripe failure aborts
    // with nothing deleted.
    try {
      await cancelTrainerBillingForDeletion(userId);
      await cancelMemberBillingForDeletion(userId);
    } catch (error) {
      console.error("[admin-delete] stripe cancellation failed for", userId, error);
      return {
        success: false as const,
        error: "Cannot delete: we couldn't cancel this user's billing with Stripe, so nothing was deleted. Try again.",
      };
    }

    await deleteUserData(userId);

    // Remove the Clerk login too, or the deleted user can sign straight back
    // in and be re-created by onboarding. The `user.deleted` webhook this
    // fires is a no-op (the row is already gone). Best-effort like the
    // self-serve path: the data is gone either way, so log for ops.
    if (target?.clerkId) {
      try {
        const clerk = await clerkClient();
        await clerk.users.deleteUser(target.clerkId);
      } catch (error) {
        console.error("[admin-delete] clerk delete failed for", target.clerkId, error);
      }
    }

    // Only log the deletion once it has actually happened — logging before
    // the delete would leave a false "deleted" audit row if the transaction
    // then fails (e.g. the relation-error path below).
    await logUserAction(AUDIT_ACTIONS.USER_DELETED, admin, userId, target);

    revalidatePath("/admin/users");
    return { success: true as const };
  } catch (e) {
    const isPrismaRelationError =
      e instanceof Error &&
      "code" in e &&
      (e as Prisma.PrismaClientKnownRequestError).code?.startsWith("P2");
    const msg = isPrismaRelationError
      ? "Cannot delete: this user has existing data that couldn't be fully cleared. Archive them instead."
      : "Failed to delete user.";
    return { success: false as const, error: msg };
  }
}
