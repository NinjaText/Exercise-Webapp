import { describe, it, expect } from "vitest";
import {
  planOrgMembershipMigration,
  type MigrationInput,
  type MigrationPlan,
} from "../org-memberships-migration";

const base = (over: Partial<MigrationInput> = {}): MigrationInput => ({
  clerkOrgs: [],
  members: [],
  invites: [],
  dbOrgIds: new Set(),
  dbUsers: [],
  existingInvites: [],
  ...over,
});

const member = (over = {}) => ({
  orgId: "org_1",
  clerkUserId: "user_1",
  primaryEmail: "a@x.com" as string | null,
  houseCoach: false,
  ...over,
});

describe("planOrgMembershipMigration", () => {
  it("creates only orgs missing in the DB", () => {
    const plan = planOrgMembershipMigration(
      base({
        clerkOrgs: [
          { id: "org_1", name: "One" },
          { id: "org_2", name: "Two" },
        ],
        dbOrgIds: new Set(["org_1"]),
      })
    );
    expect(plan.createOrgs).toEqual([{ id: "org_2", name: "Two" }]);
  });

  it("fills a null clerkOrgId from the Clerk membership", () => {
    const plan = planOrgMembershipMigration(
      base({ members: [member()], dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: null, isActive: true }] })
    );
    expect(plan.fillUserOrg).toEqual([{ userId: "db1", orgId: "org_1" }]);
    expect(plan.mismatches).toEqual([]);
  });

  it("does nothing when DB already matches", () => {
    const plan = planOrgMembershipMigration(
      base({ members: [member()], dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: "org_1", isActive: true }] })
    );
    expect(plan.fillUserOrg).toEqual([]);
    expect(plan.mismatches).toEqual([]);
  });

  it("reports a mismatch without changing anything", () => {
    const plan = planOrgMembershipMigration(
      base({ members: [member()], dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: "org_9", isActive: true }] })
    );
    expect(plan.mismatches).toEqual([{ userId: "db1", dbOrgId: "org_9", clerkOrgId: "org_1" }]);
    expect(plan.fillUserOrg).toEqual([]);
  });

  it("reports a second Clerk org for a user just filled as a mismatch", () => {
    const plan = planOrgMembershipMigration(
      base({
        members: [member(), member({ orgId: "org_2" })],
        dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: null, isActive: true }],
      })
    );
    expect(plan.fillUserOrg).toEqual([{ userId: "db1", orgId: "org_1" }]);
    expect(plan.mismatches).toEqual([{ userId: "db1", dbOrgId: "org_1", clerkOrgId: "org_2" }]);
  });

  it("skips house-coach members", () => {
    const plan = planOrgMembershipMigration(
      base({
        members: [member({ houseCoach: true })],
        dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: null, isActive: true }],
      })
    );
    expect(plan.fillUserOrg).toEqual([]);
    expect(plan.skipped).toHaveLength(1);
    expect(plan.skipped[0].reason).toBe("house-coach");
  });

  it("creates a synthetic invite for a member with no DB row", () => {
    const plan = planOrgMembershipMigration(base({ members: [member({ primaryEmail: " A@X.com " })] }));
    expect(plan.syntheticInvites).toEqual([{ orgId: "org_1", email: "a@x.com" }]);
  });

  it("skips a row-less member with no email", () => {
    const plan = planOrgMembershipMigration(base({ members: [member({ primaryEmail: null })] }));
    expect(plan.syntheticInvites).toEqual([]);
    expect(plan.skipped[0].reason).toBe("member-without-email");
  });

  it("skips synthetic invites already in the DB", () => {
    const plan = planOrgMembershipMigration(
      base({ members: [member()], existingInvites: [{ orgId: "org_1", email: "A@x.com" }] })
    );
    expect(plan.syntheticInvites).toEqual([]);
  });

  it("copies Clerk invites with expiry and profile from metadata", () => {
    const plan = planOrgMembershipMigration(
      base({
        invites: [
          {
            orgId: "org_1",
            email: "New@X.com",
            expiresAt: 1_800_000_000_000,
            publicMetadata: { invitedFirstName: "Ann", invitedLastName: "Lee", invitedPhone: "555", other: 1 },
          },
        ],
      })
    );
    expect(plan.copyInvites).toEqual([
      {
        orgId: "org_1",
        email: "new@x.com",
        expiresAt: new Date(1_800_000_000_000),
        profile: { firstName: "Ann", lastName: "Lee", phone: "555" },
      },
    ]);
  });

  it("skips copy invites already in the DB and dedupes within the run", () => {
    const inv = { orgId: "org_1", email: "n@x.com", expiresAt: 1, publicMetadata: {} };
    const plan = planOrgMembershipMigration(
      base({
        invites: [inv, inv, { ...inv, email: "old@x.com" }],
        existingInvites: [{ orgId: "org_1", email: "old@x.com" }],
      })
    );
    expect(plan.copyInvites.map((i) => i.email)).toEqual(["n@x.com"]);
  });

  it("does not add a synthetic invite when a copied invite exists for the same email", () => {
    const plan = planOrgMembershipMigration(
      base({
        members: [member()],
        invites: [{ orgId: "org_1", email: "a@x.com", expiresAt: 1, publicMetadata: {} }],
      })
    );
    expect(plan.copyInvites).toHaveLength(1);
    expect(plan.syntheticInvites).toEqual([]);
  });

  it("does not recreate a Clerk invite the trainer already revoked in the DB", () => {
    // The DB row is REVOKED; the Clerk invite is still pending in Clerk.
    const plan = planOrgMembershipMigration(
      base({
        invites: [{ orgId: "org_1", email: "Rev@x.com", expiresAt: 1, publicMetadata: {} }],
        existingInvites: [{ orgId: "org_1", email: "rev@x.com" }],
      })
    );
    expect(plan.copyInvites).toEqual([]);
  });

  it("does not recreate a Clerk invite already accepted in the DB", () => {
    const plan = planOrgMembershipMigration(
      base({
        invites: [{ orgId: "org_1", email: "acc@x.com", expiresAt: 1, publicMetadata: {} }],
        members: [member({ clerkUserId: "user_9", primaryEmail: "acc@x.com" })],
        existingInvites: [{ orgId: "org_1", email: "acc@x.com" }],
      })
    );
    expect(plan.copyInvites).toEqual([]);
    expect(plan.syntheticInvites).toEqual([]);
  });

  it("does not invite an email whose DB user is already in that org", () => {
    const plan = planOrgMembershipMigration(
      base({
        invites: [{ orgId: "org_1", email: "In@X.com", expiresAt: 1, publicMetadata: {} }],
        // Row-less in Clerk terms (different clerkId), but the email's DB user is in org_1.
        members: [member({ clerkUserId: "user_new", primaryEmail: "in@x.com" })],
        dbUsers: [{ id: "db2", clerkId: "user_old", email: "in@x.com", clerkOrgId: "org_1", isActive: true }],
      })
    );
    expect(plan.copyInvites).toEqual([]);
    expect(plan.syntheticInvites).toEqual([]);
  });

  it("still invites an email whose DB user is in a different org", () => {
    const plan = planOrgMembershipMigration(
      base({
        invites: [{ orgId: "org_1", email: "x@x.com", expiresAt: 1, publicMetadata: {} }],
        dbUsers: [{ id: "db2", clerkId: "user_old", email: "x@x.com", clerkOrgId: "org_2", isActive: true }],
      })
    );
    expect(plan.copyInvites.map((i) => i.email)).toEqual(["x@x.com"]);
  });

  it("does not copy a Clerk invite for a user filled into that org in the same run", () => {
    const plan = planOrgMembershipMigration(
      base({
        members: [member()],
        invites: [{ orgId: "org_1", email: "a@x.com", expiresAt: 1, publicMetadata: {} }],
        dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: null, isActive: true }],
      })
    );
    expect(plan.fillUserOrg).toEqual([{ userId: "db1", orgId: "org_1" }]);
    expect(plan.copyInvites).toEqual([]);
  });

  it("does not fill the org of an inactive user", () => {
    const plan = planOrgMembershipMigration(
      base({
        members: [member()],
        dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: null, isActive: false }],
      })
    );
    expect(plan.fillUserOrg).toEqual([]);
    expect(plan.syntheticInvites).toEqual([]);
    expect(plan.skipped).toEqual([{ reason: "inactive-user", detail: "db1 in org_1" }]);
  });

  it("running the plan twice against its own output yields an empty plan", () => {
    const input = base({
      clerkOrgs: [{ id: "org_1", name: "One" }],
      members: [member(), member({ clerkUserId: "user_2", primaryEmail: "b@x.com" })],
      invites: [{ orgId: "org_1", email: "c@x.com", expiresAt: 1, publicMetadata: {} }],
      dbUsers: [{ id: "db1", clerkId: "user_1", email: "a@x.com", clerkOrgId: null, isActive: true }],
    });
    const first = planOrgMembershipMigration(input);
    expect(first.createOrgs.length + first.fillUserOrg.length + first.syntheticInvites.length + first.copyInvites.length).toBe(4);

    const applied: MigrationInput = {
      ...input,
      dbOrgIds: new Set([...input.dbOrgIds, ...first.createOrgs.map((o) => o.id)]),
      dbUsers: input.dbUsers.map((u) => {
        const f = first.fillUserOrg.find((x) => x.userId === u.id);
        return f ? { ...u, clerkOrgId: f.orgId } : u;
      }),
      existingInvites: [
        ...first.syntheticInvites.map((i) => ({ orgId: i.orgId, email: i.email })),
        ...first.copyInvites.map((i) => ({ orgId: i.orgId, email: i.email })),
      ],
    };
    const second: MigrationPlan = planOrgMembershipMigration(applied);
    expect(second).toEqual({
      createOrgs: [],
      fillUserOrg: [],
      syntheticInvites: [],
      copyInvites: [],
      mismatches: [],
      skipped: [],
    });
  });
});
