"use server";

import { activeCallerOnly } from "@/lib/auth/active-user";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/current-user";
import { revalidatePath } from "next/cache";
import { logAudit, deriveActorType, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import { getOrgInvitations, type OrgInvitation } from "@/lib/services/invitation.service";
import { createOrgInvitation, revokeOrgInvitation } from "@/lib/services/org-invitation.service";

type ActionResult<T> = { success: true; data: T } | { success: false; error: string };

interface CallerContext {
  orgId: string;
  isAdmin: boolean;
  actorId: string;
  actorType: "TRAINER" | "SUPER_ADMIN";
  actorName: string;
  invitedBy: { id: string; firstName: string; lastName: string };
}

async function resolveCaller(clerkOrgId?: string): Promise<ActionResult<CallerContext>> {
  const { userId } = await auth();
  if (!userId) return { success: false, error: "Unauthorized" };

  if (clerkOrgId) {
    const admin = await requireSuperAdmin(); // redirects if not authorized
    return {
      success: true,
      data: {
        orgId: clerkOrgId,
        isAdmin: true,
        actorId: admin.id,
        actorType: "SUPER_ADMIN",
        actorName: `${admin.firstName} ${admin.lastName}`,
        invitedBy: { id: admin.id, firstName: admin.firstName, lastName: admin.lastName },
      },
    };
  }

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false, error: "User not found" };
  if (dbUser.role !== "TRAINER") return { success: false, error: "Forbidden" };
  if (!dbUser.clerkOrgId) return { success: false, error: "Organization not set up" };

  return {
    success: true,
    data: {
      orgId: dbUser.clerkOrgId,
      isAdmin: false,
      actorId: dbUser.id,
      actorType: deriveActorType(dbUser) === "SUPER_ADMIN" ? "SUPER_ADMIN" : "TRAINER",
      actorName: `${dbUser.firstName} ${dbUser.lastName}`,
      invitedBy: { id: dbUser.id, firstName: dbUser.firstName, lastName: dbUser.lastName },
    },
  };
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export async function getInvitationsAction(
  clerkOrgId?: string
): Promise<ActionResult<OrgInvitation[]>> {
  const caller = await resolveCaller(clerkOrgId);
  if (!caller.success) return caller;

  try {
    const invitations = await getOrgInvitations(caller.data.orgId);
    return { success: true, data: invitations };
  } catch (err) {
    return { success: false, error: errorMessage(err, "Failed to load invitations") };
  }
}

export async function revokeInvitationAction(
  invitationId: string,
  email: string,
  clerkOrgId?: string
): Promise<ActionResult<null>> {
  const caller = await resolveCaller(clerkOrgId);
  if (!caller.success) return caller;
  const { orgId, isAdmin, actorId, actorType, actorName } = caller.data;

  try {
    const revoked = await revokeOrgInvitation({ orgId, invitationId });
    if (!revoked.ok) return { success: false, error: "Invitation not found or already closed" };

    await logAudit({
      actorId,
      actorType,
      actorName,
      action: AUDIT_ACTIONS.USER_INVITE_REVOKED,
      targetType: "User",
      targetLabel: email,
      orgId,
    });

    revalidatePath(isAdmin ? "/admin/users" : "/clients");
    return { success: true, data: null };
  } catch (err) {
    return { success: false, error: errorMessage(err, "Failed to revoke invitation") };
  }
}

export async function resendInvitationAction(
  email: string,
  clerkOrgId?: string
): Promise<ActionResult<null>> {
  const caller = await resolveCaller(clerkOrgId);
  if (!caller.success) return caller;
  const { orgId, isAdmin, actorId, actorType, actorName, invitedBy } = caller.data;

  try {
    const created = await createOrgInvitation({ orgId, email, invitedBy });
    if (!created.ok) return { success: false, error: created.message };

    await logAudit({
      actorId,
      actorType,
      actorName,
      action: AUDIT_ACTIONS.USER_INVITED,
      targetType: "User",
      targetLabel: email,
      orgId,
    });

    revalidatePath(isAdmin ? "/admin/users" : "/clients");
    return { success: true, data: null };
  } catch (err) {
    return { success: false, error: errorMessage(err, "Failed to resend invitation") };
  }
}
