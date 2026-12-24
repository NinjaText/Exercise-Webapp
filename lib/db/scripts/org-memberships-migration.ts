/**
 * Pure planning logic for the Clerk-orgs -> DB org-membership migration
 * (spec §7). The CLI (migrate-org-memberships-to-db.ts) fetches the snapshots
 * and applies the plan; nothing here touches Clerk or the DB.
 */

export type ClerkOrgSnap = { id: string; name: string };
export type ClerkMemberSnap = { orgId: string; clerkUserId: string; primaryEmail: string | null; houseCoach: boolean };
export type ClerkInviteSnap = { orgId: string; email: string; expiresAt: number; publicMetadata: Record<string, unknown> };
export type DbUserSnap = { id: string; clerkId: string; clerkOrgId: string | null };

export type MigrationPlan = {
  createOrgs: ClerkOrgSnap[];
  fillUserOrg: { userId: string; orgId: string }[];
  syntheticInvites: { orgId: string; email: string }[]; // member with no DB row
  copyInvites: {
    orgId: string;
    email: string;
    expiresAt: Date;
    profile: { firstName?: string; lastName?: string; phone?: string };
  }[];
  mismatches: { userId: string; dbOrgId: string; clerkOrgId: string }[];
  skipped: { reason: string; detail: string }[];
};

export type MigrationInput = {
  clerkOrgs: ClerkOrgSnap[];
  members: ClerkMemberSnap[];
  invites: ClerkInviteSnap[];
  dbOrgIds: Set<string>;
  dbUsers: DbUserSnap[];
  existingPendingInvites: { orgId: string; email: string }[];
};

const norm = (email: string) => email.trim().toLowerCase();
const key = (orgId: string, email: string) => `${orgId}\u0000${email}`;

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

export function planOrgMembershipMigration(input: MigrationInput): MigrationPlan {
  const plan: MigrationPlan = {
    createOrgs: [],
    fillUserOrg: [],
    syntheticInvites: [],
    copyInvites: [],
    mismatches: [],
    skipped: [],
  };

  const seenOrgs = new Set(input.dbOrgIds);
  for (const org of input.clerkOrgs) {
    if (seenOrgs.has(org.id)) continue;
    seenOrgs.add(org.id);
    plan.createOrgs.push(org);
  }

  // (org,email) pairs that already have, or will have, a pending DB invite.
  const pending = new Set(input.existingPendingInvites.map((i) => key(i.orgId, norm(i.email))));

  // Pending Clerk invitations first so they keep their original expiry.
  for (const inv of input.invites) {
    const email = norm(inv.email);
    if (!email) {
      plan.skipped.push({ reason: "invite-without-email", detail: `org ${inv.orgId}` });
      continue;
    }
    const k = key(inv.orgId, email);
    if (pending.has(k)) continue;
    pending.add(k);
    const md = inv.publicMetadata ?? {};
    const profile: { firstName?: string; lastName?: string; phone?: string } = {};
    const firstName = str(md.invitedFirstName);
    const lastName = str(md.invitedLastName);
    const phone = str(md.invitedPhone);
    if (firstName) profile.firstName = firstName;
    if (lastName) profile.lastName = lastName;
    if (phone) profile.phone = phone;
    plan.copyInvites.push({ orgId: inv.orgId, email, expiresAt: new Date(inv.expiresAt), profile });
  }

  const dbByClerkId = new Map(input.dbUsers.map((u) => [u.clerkId, u]));
  const orgOf = new Map(input.dbUsers.map((u) => [u.id, u.clerkOrgId]));

  for (const m of input.members) {
    if (m.houseCoach) {
      plan.skipped.push({ reason: "house-coach", detail: `${m.clerkUserId} in ${m.orgId}` });
      continue;
    }
    const dbUser = dbByClerkId.get(m.clerkUserId);
    if (dbUser) {
      const current = orgOf.get(dbUser.id) ?? null;
      if (current === null) {
        plan.fillUserOrg.push({ userId: dbUser.id, orgId: m.orgId });
        orgOf.set(dbUser.id, m.orgId);
      } else if (current !== m.orgId) {
        plan.mismatches.push({ userId: dbUser.id, dbOrgId: current, clerkOrgId: m.orgId });
      }
      continue;
    }
    const email = m.primaryEmail ? norm(m.primaryEmail) : "";
    if (!email) {
      plan.skipped.push({ reason: "member-without-email", detail: `${m.clerkUserId} in ${m.orgId}` });
      continue;
    }
    const k = key(m.orgId, email);
    if (pending.has(k)) continue;
    pending.add(k);
    plan.syntheticInvites.push({ orgId: m.orgId, email });
  }

  return plan;
}
