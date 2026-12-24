import "server-only";

import * as React from "react";
import { createHash, randomBytes } from "crypto";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { getEmailBranding, templateBrand } from "@/lib/email/branding";
import { isPlainEmailAddress, sendEmail } from "@/lib/email/send";
import { OrgInvitationEmail } from "@/lib/email/templates/org-invitation";
import { canAssignPurchaseTo } from "@/lib/services/org-assignment";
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
