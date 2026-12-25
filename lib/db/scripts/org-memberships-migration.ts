/**
 * Pure planning logic for the Clerk-orgs -> DB org-membership migration
 * (spec §7). The CLI (migrate-org-memberships-to-db.ts) fetches the snapshots
 * and applies the plan; nothing here touches Clerk or the DB.
 */

export type ClerkOrgSnap = { id: string; name: string };
export type ClerkMemberSnap = { orgId: string; clerkUserId: string; primaryEmail: string | null; houseCoach: boolean };
export type ClerkInviteSnap = { orgId: string; email: string; expiresAt: number; publicMetadata: Record<string, unknown> };
export type DbUserSnap = { id: string; clerkId: string; email: string; clerkOrgId: string | null; isActive: boolean };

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
  /** Every DB OrgInvitation (org, email), whatever its status: a revoked or
   * accepted row must not be recreated from a still-pending Clerk invite. */
  existingInvites: { orgId: string; email: string }[];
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

  const dbByClerkId = new Map(input.dbUsers.map((u) => [u.clerkId, u]));
  const orgOf = new Map(input.dbUsers.map((u) => [u.id, u.clerkOrgId]));

  // Members with a DB row first, so invites below see the orgs filled here.
  const rowless: ClerkMemberSnap[] = [];
  for (const m of input.members) {
    if (m.houseCoach) {
      plan.skipped.push({ reason: "house-coach", detail: `${m.clerkUserId} in ${m.orgId}` });
      continue;
    }
    const dbUser = dbByClerkId.get(m.clerkUserId);
    if (!dbUser) {
      rowless.push(m);
      continue;
    }
    const current = orgOf.get(dbUser.id) ?? null;
    if (current === null) {
      if (dbUser.isActive === false) {
        plan.skipped.push({ reason: "inactive-user", detail: `${dbUser.id} in ${m.orgId}` });
        continue;
      }
      plan.fillUserOrg.push({ userId: dbUser.id, orgId: m.orgId });
      orgOf.set(dbUser.id, m.orgId);
    } else if (current !== m.orgId) {
      plan.mismatches.push({ userId: dbUser.id, dbOrgId: current, clerkOrgId: m.orgId });
    }
  }

  // (org,email) pairs that already have (any status), or will have, a DB invite,
  // plus pairs whose DB user is already in that org — none get a new invite.
  const covered = new Set(input.existingInvites.map((i) => key(i.orgId, norm(i.email))));
  for (const u of input.dbUsers) {
    const org = orgOf.get(u.id);
    if (org && u.email) covered.add(key(org, norm(u.email)));
  }

  // Pending Clerk invitations before synthetic ones so they keep their original expiry.
  for (const inv of input.invites) {
    const email = norm(inv.email);
    if (!email) {
      plan.skipped.push({ reason: "invite-without-email", detail: `org ${inv.orgId}` });
      continue;
    }
    const k = key(inv.orgId, email);
    if (covered.has(k)) continue;
    covered.add(k);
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

  for (const m of rowless) {
    const email = m.primaryEmail ? norm(m.primaryEmail) : "";
    if (!email) {
      plan.skipped.push({ reason: "member-without-email", detail: `${m.clerkUserId} in ${m.orgId}` });
      continue;
    }
    const k = key(m.orgId, email);
    if (covered.has(k)) continue;
    covered.add(k);
    plan.syntheticInvites.push({ orgId: m.orgId, email });
  }

  return plan;
}
