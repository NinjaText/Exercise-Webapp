import "server-only";

import * as React from "react";
import { createHash, randomBytes } from "crypto";
import { clerkClient } from "@clerk/nextjs/server";
import type { OrgInvitation as OrgInvitationRow } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getEmailBranding, templateBrand } from "@/lib/email/branding";
import { isPlainEmailAddress, sendEmail } from "@/lib/email/send";
import { OrgInvitationEmail } from "@/lib/email/templates/org-invitation";
import { canAssignPurchaseTo } from "@/lib/services/org-assignment";
import { attachUserToOrg } from "@/lib/orgs/membership";
import { getOrgCapabilities } from "@/lib/org-capabilities";
import { ensureMemberSubscription } from "@/lib/services/club-member.service";
import { applyPendingAssignmentsForNewClient } from "@/lib/services/pending-program-assignment.service";
import { AUDIT_ACTIONS, deriveActorType, logAudit } from "@/lib/services/audit-log.service";
import type { InvitationStatus, OrgInvitation } from "@/lib/services/invitation.service";
import { appBaseUrl } from "@/lib/utils/app-url";

const INVITE_EXPIRY_DAYS = 30;

export type InviteError = "already_member" | "other_account" | "invalid_email";

export type CreateOrgInvitationResult =
  | { ok: true; invitation: OrgInvitation; emailSent: boolean }
  | { ok: false; error: InviteError; message: string };

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function inviteLinkFor(token: string): string {
  return `${appBaseUrl()}/invite/${token}`;
}

/** Best-effort: the Clerk ticket is only a sign-up convenience. */
async function revokeClerkTicket(clerkInvitationId: string | null | undefined): Promise<void> {
  if (!clerkInvitationId) return;
  try {
    const client = await clerkClient();
    await client.invitations.revokeInvitation(clerkInvitationId);
  } catch (err) {
    console.error(`[org-invitation] Clerk ticket revoke failed for ${clerkInvitationId}:`, err);
  }
}

async function revokeRows(rows: Array<{ id: string; clerkInvitationId: string | null }>): Promise<void> {
  if (rows.length === 0) return;
  await prisma.orgInvitation.updateMany({
    where: { id: { in: rows.map((r) => r.id) }, status: "PENDING" },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  await Promise.all(rows.map((r) => revokeClerkTicket(r.clerkInvitationId)));
}

/** true = no Clerk account for this email, false = has one, null = unknown (Clerk failed). */
async function noClerkUserFor(email: string): Promise<boolean | null> {
  try {
    const client = await clerkClient();
    const { data } = await client.users.getUserList({ emailAddress: [email], limit: 1 });
    return data.length === 0;
  } catch (err) {
    console.error("[org-invitation] Clerk user lookup failed:", err);
    return null;
  }
}

export async function createOrgInvitation(args: {
  orgId: string;
  email: string;
  invitedBy: { id: string; firstName: string; lastName: string } | null;
  profile?: { firstName?: string; lastName?: string; phone?: string };
  sendEmail?: boolean;
}): Promise<CreateOrgInvitationResult> {
  const email = args.email.trim().toLowerCase();
  if (!isPlainEmailAddress(email)) {
    return { ok: false, error: "invalid_email", message: "Enter a valid email address." };
  }

  const existing = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { role: true, clerkOrgId: true },
  });
  if (existing) {
    if (existing.clerkOrgId === args.orgId) {
      return { ok: false, error: "already_member", message: "This person is already a member." };
    }
    if (!canAssignPurchaseTo(existing, args.orgId)) {
      return {
        ok: false,
        error: "other_account",
        message: "This email belongs to an account that can't be invited here.",
      };
    }
  }

  const token = randomBytes(32).toString("base64url");
  const inviteLink = inviteLinkFor(token);
  const row = await prisma.orgInvitation.create({
    data: {
      clerkOrgId: args.orgId,
      email,
      role: "CLIENT",
      tokenHash: hashInviteToken(token),
      invitedById: args.invitedBy?.id ?? null,
      invitedFirstName: args.profile?.firstName ?? null,
      invitedLastName: args.profile?.lastName ?? null,
      invitedPhone: args.profile?.phone ?? null,
      expiresAt: new Date(Date.now() + INVITE_EXPIRY_DAYS * 86_400_000),
    },
  });

  // At most one PENDING per (org, email), even under concurrent calls: after
  // creating ours, revoke only OLDER PENDING siblings (ObjectId order, incl. their Clerk
  // tickets). Never newer ones: two racing creates must not revoke each other.
  const siblings = await prisma.orgInvitation.findMany({
    where: { clerkOrgId: args.orgId, email, status: "PENDING", id: { lt: row.id } },
    select: { id: true, clerkInvitationId: true },
  });
  await revokeRows(siblings);

  let saved = row;
  let href = inviteLink;
  if ((await noClerkUserFor(email)) === true) {
    try {
      const client = await clerkClient();
      const ticket = await client.invitations.createInvitation({
        emailAddress: email,
        notify: false,
        ignoreExisting: true,
        redirectUrl: inviteLink,
        expiresInDays: INVITE_EXPIRY_DAYS,
        publicMetadata: { orgInvitationId: row.id },
      });
      saved = await prisma.orgInvitation.update({
        where: { id: row.id },
        data: { clerkInvitationId: ticket.id },
      });
      href = ticket.url ?? inviteLink;
    } catch (err) {
      console.error("[org-invitation] Clerk ticket creation failed; using plain link:", err);
    }
  }

  let emailSent = false;
  if (args.sendEmail !== false) {
    const [branding, org] = await Promise.all([
      getEmailBranding(args.orgId),
      prisma.organization.findUnique({ where: { clerkOrgId: args.orgId }, select: { name: true } }),
    ]);
    const orgName = org?.name || branding.organizationName;
    const inviterName =
      `${args.invitedBy?.firstName ?? ""} ${args.invitedBy?.lastName ?? ""}`.trim() || null;
    emailSent = await sendEmail({
      to: email,
      subject: `You're invited to join ${orgName}`,
      react: React.createElement(OrgInvitationEmail, {
        orgName,
        inviterName,
        inviteeFirstName: args.profile?.firstName?.trim() || null,
        acceptUrl: href,
        expiresInDays: INVITE_EXPIRY_DAYS,
        brand: templateBrand(branding),
      }),
      fromName: branding.fromName,
      replyTo: branding.replyTo,
    });
  }

  const invitation: OrgInvitation = {
    id: saved.id,
    email: saved.email,
    status: saved.status.toLowerCase() as InvitationStatus,
    createdAt: saved.createdAt.getTime(),
    expiresAt: saved.expiresAt.getTime(),
  };
  return { ok: true, invitation, emailSent };
}

/**
 * Revokes an invitation of this org, and every other PENDING row for the same
 * (org, email), so no stale token survives (and its Clerk ticket, best-effort).
 */
export async function revokeOrgInvitation(args: {
  orgId: string;
  invitationId: string;
}): Promise<{ ok: boolean }> {
  const target = await prisma.orgInvitation.findFirst({
    where: { id: args.invitationId, clerkOrgId: args.orgId },
    select: { clerkOrgId: true, email: true },
  });
  if (!target) return { ok: false };
  const rows = await prisma.orgInvitation.findMany({
    where: { clerkOrgId: target.clerkOrgId, email: target.email, status: "PENDING" },
    select: { id: true, clerkInvitationId: true },
  });
  if (rows.length === 0) return { ok: false };
  await revokeRows(rows);
  return { ok: true };
}

export type InviteLookup =
  | { state: "valid"; invitation: OrgInvitationRow }
  | { state: "invalid" | "revoked" | "expired" }
  | { state: "accepted"; invitation: OrgInvitationRow };

const isExpired = (row: Pick<OrgInvitationRow, "expiresAt">) => row.expiresAt.getTime() <= Date.now();

/** Resolves the raw token from an invite link. Only CLIENT invites are honoured. */
export async function findInvitationByToken(token: string): Promise<InviteLookup> {
  if (!token) return { state: "invalid" };
  const row = await prisma.orgInvitation.findUnique({ where: { tokenHash: hashInviteToken(token) } });
  if (!row || row.role !== "CLIENT") return { state: "invalid" };
  switch (row.status) {
    case "ACCEPTED":
      return { state: "accepted", invitation: row };
    case "REVOKED":
      return { state: "revoked" };
    case "EXPIRED":
      return { state: "expired" };
    default:
      return isExpired(row) ? { state: "expired" } : { state: "valid", invitation: row };
  }
}

/** Backstop lookup: the newest live PENDING CLIENT invite for any of these emails. */
export async function findPendingInvitationForEmails(emails: string[]): Promise<OrgInvitationRow | null> {
  const normalized = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (normalized.length === 0) return null;
  return prisma.orgInvitation.findFirst({
    where: {
      email: { in: normalized },
      status: "PENDING",
      role: "CLIENT",
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
}

/** The Clerk user's verified email addresses, lower-cased. Unverified ones prove nothing. */
export function verifiedEmailsOf(clerkUser: {
  emailAddresses: { emailAddress: string; verification?: { status?: string | null } | null }[];
}): string[] {
  return clerkUser.emailAddresses
    .filter((e) => e.verification?.status === "verified")
    .map((e) => e.emailAddress.trim().toLowerCase());
}

type AcceptFailure = "email_mismatch" | "other_account" | "not_pending" | "expired";

export type AcceptResult =
  | { ok: true; userId: string; onboarded: boolean }
  | { ok: false; reason: AcceptFailure };

export type AcceptCheck =
  /** This user already accepted it: just send them on. */
  | { ok: true; state: "accepted_by_you"; userId: string; onboarded: boolean }
  /** Acceptable: show the confirmation. */
  | { ok: true; state: "ready"; invitation: OrgInvitationRow }
  | { ok: false; reason: AcceptFailure };

type ClerkUser = Awaited<ReturnType<Awaited<ReturnType<typeof clerkClient>>["users"]["getUser"]>>;

type Evaluation =
  | { kind: "done"; userId: string; onboarded: boolean }
  | { kind: "ready"; inv: OrgInvitationRow; clerkUser: ClerkUser }
  /** `expireId`: a PENDING row past its expiry, which accept (only) marks EXPIRED. */
  | { kind: "fail"; reason: AcceptFailure; expireId?: string };

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/**
 * The acceptance rules, read-only. The invite email must be one of the
 * user's VERIFIED Clerk addresses: that, not the link, proves ownership.
 */
async function evaluateInvitation(args: { invitationId: string; clerkUserId: string }): Promise<Evaluation> {
  // /invite/accept passes the id straight from the query string.
  if (!OBJECT_ID.test(args.invitationId)) return { kind: "fail", reason: "not_pending" };
  const inv = await prisma.orgInvitation.findUnique({ where: { id: args.invitationId } });
  if (!inv || inv.role !== "CLIENT") return { kind: "fail", reason: "not_pending" };

  if (inv.status === "ACCEPTED") {
    const me = await prisma.user.findUnique({
      where: { clerkId: args.clerkUserId },
      select: { id: true, onboarded: true },
    });
    if (me && inv.acceptedUserId === me.id) return { kind: "done", userId: me.id, onboarded: me.onboarded };
    return { kind: "fail", reason: "not_pending" };
  }
  if (inv.status === "EXPIRED") return { kind: "fail", reason: "expired" };
  if (inv.status !== "PENDING") return { kind: "fail", reason: "not_pending" };
  if (isExpired(inv)) return { kind: "fail", reason: "expired", expireId: inv.id };

  const client = await clerkClient();
  const clerkUser = await client.users.getUser(args.clerkUserId);
  if (!verifiedEmailsOf(clerkUser).includes(inv.email.toLowerCase())) {
    return { kind: "fail", reason: "email_mismatch" };
  }
  // Same linking rule attachUserToOrg enforces, checked up front so the
  // confirmation is never offered to an account that can't be linked.
  const existing = await prisma.user.findUnique({
    where: { clerkId: args.clerkUserId },
    select: { role: true, clerkOrgId: true },
  });
  if (existing && !canAssignPurchaseTo(existing, inv.clerkOrgId)) {
    return { kind: "fail", reason: "other_account" };
  }
  return { kind: "ready", inv, clerkUser };
}

/** Side-effect-free: may this signed-in user accept this invitation? */
export async function checkOrgInvitationAcceptable(args: {
  invitationId: string;
  clerkUserId: string;
}): Promise<AcceptCheck> {
  const e = await evaluateInvitation(args);
  if (e.kind === "done") return { ok: true, state: "accepted_by_you", userId: e.userId, onboarded: e.onboarded };
  if (e.kind === "ready") return { ok: true, state: "ready", invitation: e.inv };
  return { ok: false, reason: e.reason };
}

/**
 * Links the signed-in Clerk user into the invite's org (only ever from an
 * explicit confirm: the accept server action). Idempotent for the user who
 * already accepted.
 */
export async function acceptOrgInvitation(args: {
  invitationId: string;
  clerkUserId: string;
}): Promise<AcceptResult> {
  const e = await evaluateInvitation(args);
  if (e.kind === "done") return { ok: true, userId: e.userId, onboarded: e.onboarded };
  if (e.kind === "fail") {
    if (e.expireId) {
      await prisma.orgInvitation.updateMany({
        where: { id: e.expireId, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
    }
    return { ok: false, reason: e.reason };
  }
  const { inv, clerkUser } = e;

  const attached = await attachUserToOrg({
    clerkUser,
    orgId: inv.clerkOrgId,
    profile: {
      firstName: inv.invitedFirstName ?? undefined,
      lastName: inv.invitedLastName ?? undefined,
      phone: inv.invitedPhone ?? undefined,
    },
  });
  if (!attached.ok) {
    return { ok: false, reason: attached.reason === "no_email" ? "email_mismatch" : attached.reason };
  }
  const user = attached.user;

  // Claim first (race-safe): only the request that flips PENDING → ACCEPTED
  // runs the follow-ups and the audit.
  const { count } = await prisma.orgInvitation.updateMany({
    where: { id: inv.id, status: "PENDING" },
    data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedUserId: user.id },
  });
  if (count === 0) {
    const now = await prisma.orgInvitation.findUnique({
      where: { id: inv.id },
      select: { status: true, acceptedUserId: true },
    });
    if (now?.status === "ACCEPTED" && now.acceptedUserId === user.id) {
      return { ok: true, userId: user.id, onboarded: user.onboarded };
    }
    return { ok: false, reason: "not_pending" };
  }

  // Same best-effort follow-ups the organizationMembership.created webhook ran.
  try {
    const org = await prisma.organization.findUnique({ where: { clerkOrgId: inv.clerkOrgId } });
    if (org && getOrgCapabilities(org).billing === "member") {
      await ensureMemberSubscription(user.id, org);
    }
  } catch (error) {
    console.error("[org-invitation] Failed to ensure member subscription:", error);
  }
  try {
    const trainer = await prisma.user.findFirst({
      where: { clerkOrgId: inv.clerkOrgId, role: "TRAINER" },
      select: { id: true },
    });
    if (trainer) await applyPendingAssignmentsForNewClient(trainer.id, inv.email, user.id);
  } catch (error) {
    console.error("[org-invitation] Failed to apply pending program assignments:", error);
  }

  await logAudit({
    actorId: user.id,
    actorType: deriveActorType(user),
    actorName: `${user.firstName} ${user.lastName}`.trim() || user.email,
    action: AUDIT_ACTIONS.USER_INVITE_ACCEPTED,
    targetType: "User",
    targetId: user.id,
    targetLabel: user.email,
    orgId: inv.clerkOrgId,
    metadata: { invitationId: inv.id },
  });
  return { ok: true, userId: user.id, onboarded: user.onboarded };
}
