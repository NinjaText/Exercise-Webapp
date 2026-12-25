import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canAssignPurchaseTo } from "@/lib/services/org-assignment";
import { consentFieldsFromClerkUser } from "@/lib/legal/consent";

export type AttachProfile = { firstName?: string; lastName?: string; phone?: string };
export type AttachResult =
  | { ok: true; user: User; created: boolean }
  | { ok: false; reason: "other_account" | "no_email" };

/**
 * Links a Clerk user into an org's DB `User` row (creating it if needed).
 * Only an org-less CLIENT or a CLIENT already in this org may be linked
 * (`canAssignPurchaseTo`); anyone else is refused with no write.
 */
export async function attachUserToOrg(args: {
  clerkUser: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    imageUrl: string;
    primaryEmailAddressId: string | null;
    emailAddresses: { id: string; emailAddress: string }[];
    unsafeMetadata?: unknown;
    createdAt: number;
  };
  orgId: string;
  profile?: AttachProfile;
  onboarded?: boolean;
}): Promise<AttachResult> {
  const { clerkUser, orgId, profile, onboarded = false } = args;

  const email =
    clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId)?.emailAddress ??
    clerkUser.emailAddresses[0]?.emailAddress;
  if (!email) return { ok: false, reason: "no_email" };

  const existing = await prisma.user.findUnique({ where: { clerkId: clerkUser.id } });
  if (existing && !canAssignPurchaseTo(existing, orgId)) return { ok: false, reason: "other_account" };

  // No `email` here: User.email is unique, so overwriting it could collide
  // with another row and fail the join. The user.updated webhook syncs it.
  const update = {
    clerkOrgId: orgId,
    imageUrl: clerkUser.imageUrl,
    ...(onboarded ? { onboarded: true } : {}),
  };
  const create = {
    clerkId: clerkUser.id,
    email,
    firstName: profile?.firstName ?? clerkUser.firstName ?? "",
    lastName: profile?.lastName ?? clerkUser.lastName ?? "",
    phone: profile?.phone,
    imageUrl: clerkUser.imageUrl,
    role: "CLIENT" as const,
    clerkOrgId: orgId,
    onboarded,
    ...consentFieldsFromClerkUser(clerkUser),
  };

  try {
    const user = await prisma.user.upsert({ where: { clerkId: clerkUser.id }, update, create });
    return { ok: true, user, created: !existing };
  } catch (err) {
    // Mongo upserts aren't atomic: a concurrent writer can create the same
    // clerkId between our find and insert. Re-read, re-check, and update.
    if (!isClerkIdConflict(err)) throw err;
    const raced = await prisma.user.findUnique({ where: { clerkId: clerkUser.id } });
    if (!raced) throw err;
    if (!canAssignPurchaseTo(raced, orgId)) return { ok: false, reason: "other_account" };
    const user = await prisma.user.update({ where: { clerkId: clerkUser.id }, data: update });
    return { ok: true, user, created: false };
  }
}

/**
 * A P2002 on clerkId (or with an unknown target). Conflicts on other unique
 * fields (e.g. email) aren't a race on this user, so they're rethrown.
 */
function isClerkIdConflict(err: unknown): boolean {
  const e = err as { code?: string; meta?: { target?: unknown } };
  if (e.code !== "P2002") return false;
  const target = e.meta?.target;
  if (typeof target === "string") return target.includes("clerkId");
  if (Array.isArray(target)) return target.some((t) => String(t).includes("clerkId"));
  return true;
}
