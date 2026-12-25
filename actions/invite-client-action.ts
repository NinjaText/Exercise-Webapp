"use server";

import { activeCallerOnly } from "@/lib/auth/active-user";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { logAudit, deriveActorType, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import { checkClientLimit } from "@/lib/billing/client-limit";
import { isSuperAdmin } from "@/lib/current-user";
import { createOrgInvitation } from "@/lib/services/org-invitation.service";

export interface InviteClientInput {
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
}

/**
 * Shape of the invite-time details the Clerk invitation `publicMetadata` used
 * to carry. No longer sent to Clerk (the DB invitation stores the profile), but
 * still exported because the transitional webhook branch reads it.
 */
export interface InviteClientMetadata {
  // Clerk types invitation metadata as an open JSON bag, so the index
  // signature is required for this to be assignable to their param type.
  [key: string]: unknown;
  invitedFirstName?: string;
  invitedLastName?: string;
  invitedPhone?: string;
}

/** Trims a value and drops it entirely when empty — Clerk metadata shouldn't carry "". */
function optionalTrimmed(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Invites a client to the calling trainer's Clerk organization.
 *
 * Accepts either a bare email string (the original signature, still used by
 * existing callers and tests) or an object carrying the optional profile
 * details captured in the invite dialog.
 */
export async function inviteClientAction(input: string | InviteClientInput) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };
  if (dbUser.role !== "TRAINER") return { success: false as const, error: "Forbidden" };
  if (!dbUser.clerkOrgId) return { success: false as const, error: "Organization not set up" };

  const normalized: InviteClientInput = typeof input === "string" ? { email: input } : input;

  const trimmedEmail = normalized.email.trim().toLowerCase();
  if (!trimmedEmail) return { success: false as const, error: "Email is required" };

  const profile = {
    firstName: optionalTrimmed(normalized.firstName),
    lastName: optionalTrimmed(normalized.lastName),
    phone: optionalTrimmed(normalized.phone),
  };

  // Plan client cap (trainer orgs only; clubs and exempt accounts are uncapped).
  const limit = await checkClientLimit(dbUser, 1, { isAdmin: await isSuperAdmin() });
  if (!limit.ok) {
    return { success: false as const, error: limit.error, code: "client_limit" as const, upgradeHref: limit.upgradeHref };
  }

  let created: Awaited<ReturnType<typeof createOrgInvitation>>;
  try {
    created = await createOrgInvitation({
      orgId: dbUser.clerkOrgId,
      email: trimmedEmail,
      invitedBy: { id: dbUser.id, firstName: dbUser.firstName, lastName: dbUser.lastName },
      profile,
    });
  } catch (err: unknown) {
    console.error("Failed to invite client:", err);
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to send invitation" };
  }
  if (!created.ok) return { success: false as const, error: created.message };

  await logAudit({
    actorId: dbUser.id,
    actorType: deriveActorType(dbUser),
    actorName: `${dbUser.firstName} ${dbUser.lastName}`,
    action: AUDIT_ACTIONS.USER_INVITED,
    targetType: "User",
    targetLabel: trimmedEmail,
    orgId: dbUser.clerkOrgId,
  });

  revalidatePath("/clients");
  return { success: true as const, data: { email: trimmedEmail, emailSent: created.emailSent } };
}
