import { createHash, randomBytes } from "node:crypto";
import { createClerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import {
  planOrgMembershipMigration,
  type ClerkInviteSnap,
  type ClerkMemberSnap,
  type ClerkOrgSnap,
} from "./org-memberships-migration";

/**
 * One-shot, idempotent move of org memberships from Clerk Organizations into
 * the DB (spec §7). Dry run by default; pass --apply to write.
 *
 *   npm run db:migrate-org-memberships             # dry run, prints the report
 *   npm run db:migrate-org-memberships -- --apply  # write
 *
 * Reads Clerk only (orgs, memberships, pending org invitations). It never
 * revokes Clerk invitations, creates Clerk tickets or sends email. Writes:
 *   - Organization rows for Clerk orgs missing in the DB
 *   - User.clerkOrgId where it is currently unset (inactive users are skipped)
 *   - PENDING OrgInvitation rows (copied Clerk invites, plus synthetic ones for
 *     Clerk members with no DB row), invitedById = null. No invite is created
 *     for an (org, email) that already has a DB invite of any status, or whose
 *     DB user is already in that org.
 * Mismatches (Clerk org != DB org) are reported only.
 * Run before deploy, then again right after deploy. Safe to re-run.
 */

const PAGE = 100;
const SYNTHETIC_EXPIRY_DAYS = 30;

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const e = err as { status?: number; retryAfter?: number; clerkError?: boolean };
      const retryable = e.status === 429 || (e.clerkError === true && e.status === undefined);
      if (!retryable || attempt >= 5) throw err;
      await new Promise((r) => setTimeout(r, (e.retryAfter ?? 2 ** attempt) * 1000));
    }
  }
}

async function allPages<T>(fetch: (page: { limit: number; offset: number }) => Promise<{ data: T[]; totalCount: number }>) {
  const out: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, totalCount } = await withRetry(() => fetch({ limit: PAGE, offset }));
    out.push(...data);
    if (data.length < PAGE || out.length >= totalCount) return out;
  }
}

const newTokenHash = () => createHash("sha256").update(randomBytes(32).toString("base64url")).digest("hex");

async function main() {
  // tsx doesn't load .env; Node's loader never overrides already-set vars.
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file — rely on the environment.
  }
  const apply = process.argv.includes("--apply");
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) throw new Error("CLERK_SECRET_KEY is not set");
  const clerk = createClerkClient({ secretKey });

  const dbHost = /@([^/?]+)/.exec(process.env.DATABASE_URL ?? "")?.[1] ?? "(unknown)";
  console.log(`${apply ? "APPLY" : "DRY RUN — nothing is written (pass --apply)"} · database ${dbHost}\n`);

  // --- Read Clerk ---
  const orgs = await allPages((p) => clerk.organizations.getOrganizationList(p));
  const clerkOrgs: ClerkOrgSnap[] = orgs.map((o) => ({ id: o.id, name: o.name }));

  const rawMembers: { orgId: string; clerkUserId: string }[] = [];
  const invites: ClerkInviteSnap[] = [];
  for (const org of orgs) {
    const members = await allPages((p) =>
      clerk.organizations.getOrganizationMembershipList({ organizationId: org.id, ...p })
    );
    for (const m of members) {
      const clerkUserId = m.publicUserData?.userId;
      if (clerkUserId) rawMembers.push({ orgId: org.id, clerkUserId });
    }
    const pending = await allPages((p) =>
      clerk.organizations.getOrganizationInvitationList({ organizationId: org.id, status: ["pending"], ...p })
    );
    for (const inv of pending) {
      invites.push({
        orgId: org.id,
        email: inv.emailAddress,
        expiresAt: inv.expiresAt ?? Date.now() + SYNTHETIC_EXPIRY_DAYS * 86_400_000,
        publicMetadata: (inv.publicMetadata ?? {}) as Record<string, unknown>,
      });
    }
  }

  // Primary email + houseCoach flag for every member.
  const userIds = [...new Set(rawMembers.map((m) => m.clerkUserId))];
  const userInfo = new Map<string, { primaryEmail: string | null; houseCoach: boolean }>();
  for (let i = 0; i < userIds.length; i += PAGE) {
    const batch = userIds.slice(i, i + PAGE);
    const res = await withRetry(() => clerk.users.getUserList({ userId: batch, limit: PAGE }));
    for (const u of res.data) {
      const primary = u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId) ?? u.emailAddresses[0];
      userInfo.set(u.id, {
        primaryEmail: primary?.emailAddress ?? null,
        houseCoach: (u.publicMetadata as { houseCoach?: unknown } | undefined)?.houseCoach === true,
      });
    }
  }
  const members: ClerkMemberSnap[] = rawMembers.map((m) => ({
    ...m,
    primaryEmail: userInfo.get(m.clerkUserId)?.primaryEmail ?? null,
    houseCoach: userInfo.get(m.clerkUserId)?.houseCoach ?? false,
  }));

  // --- Read DB ---
  const [dbOrgs, dbUsers, inviteRows] = await Promise.all([
    prisma.organization.findMany({ select: { clerkOrgId: true } }),
    prisma.user.findMany({ select: { id: true, clerkId: true, email: true, clerkOrgId: true, isActive: true } }),
    // Every status: a revoked/accepted row must not be recreated from Clerk.
    prisma.orgInvitation.findMany({ select: { clerkOrgId: true, email: true } }),
  ]);

  const plan = planOrgMembershipMigration({
    clerkOrgs,
    members,
    invites,
    dbOrgIds: new Set(dbOrgs.map((o) => o.clerkOrgId)),
    dbUsers: dbUsers.map((u) => ({
      id: u.id,
      clerkId: u.clerkId,
      email: u.email,
      clerkOrgId: u.clerkOrgId ?? null,
      isActive: u.isActive,
    })),
    existingInvites: inviteRows.map((r) => ({ orgId: r.clerkOrgId, email: r.email })),
  });

  // --- Apply ---
  const will = apply ? "" : "to be ";
  if (apply) {
    for (const org of plan.createOrgs) {
      await prisma.organization.create({ data: { clerkOrgId: org.id, name: org.name } });
    }
    for (const f of plan.fillUserOrg) {
      // Guarded: only where still unset (null or missing field).
      await prisma.user.updateMany({
        where: { id: f.userId, OR: [{ clerkOrgId: null }, { clerkOrgId: { isSet: false } }] },
        data: { clerkOrgId: f.orgId },
      });
    }
    for (const inv of plan.copyInvites) {
      await prisma.orgInvitation.create({
        data: {
          clerkOrgId: inv.orgId,
          email: inv.email,
          role: "CLIENT",
          status: "PENDING",
          tokenHash: newTokenHash(),
          invitedById: null,
          invitedFirstName: inv.profile.firstName ?? null,
          invitedLastName: inv.profile.lastName ?? null,
          invitedPhone: inv.profile.phone ?? null,
          expiresAt: inv.expiresAt,
        },
      });
    }
    for (const inv of plan.syntheticInvites) {
      await prisma.orgInvitation.create({
        data: {
          clerkOrgId: inv.orgId,
          email: inv.email,
          role: "CLIENT",
          status: "PENDING",
          tokenHash: newTokenHash(),
          invitedById: null,
          expiresAt: new Date(Date.now() + SYNTHETIC_EXPIRY_DAYS * 86_400_000),
        },
      });
    }
  }

  // --- Report ---
  console.log(`Clerk: ${clerkOrgs.length} orgs, ${members.length} memberships, ${invites.length} pending invitations`);
  console.log(`  ${plan.createOrgs.length} organizations ${will}created`);
  for (const o of plan.createOrgs) console.log(`    ${o.id}  ${o.name}`);
  console.log(`  ${plan.fillUserOrg.length} users ${will}filled with clerkOrgId`);
  for (const f of plan.fillUserOrg) console.log(`    user ${f.userId} -> ${f.orgId}`);
  console.log(`  ${plan.copyInvites.length} Clerk invitations ${will}copied to DB`);
  console.log(`  ${plan.syntheticInvites.length} synthetic invites ${will}created (members with no DB row)`);
  for (const s of plan.syntheticInvites) console.log(`    ${s.orgId}  ${s.email}`);
  console.log(`  ${plan.mismatches.length} mismatches (reported only)`);
  for (const m of plan.mismatches) console.log(`    user ${m.userId}: DB ${m.dbOrgId} vs Clerk ${m.clerkOrgId}`);
  console.log(`  ${plan.skipped.length} skipped`);
  for (const s of plan.skipped) console.log(`    ${s.reason}: ${s.detail}`);

  if (!apply) console.log("\nDRY RUN — nothing written. Re-run with --apply.");
  else console.log("\nApplied.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Org membership migration failed:", err);
    process.exit(1);
  });
