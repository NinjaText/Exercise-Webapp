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
  existingPendingInvites: [],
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
      base({ members: [member()], dbUsers: [{ id: "db1", clerkId: "user_1", clerkOrgId: null }] })
    );
    expect(plan.fillUserOrg).toEqual([{ userId: "db1", orgId: "org_1" }]);
    expect(plan.mismatches).toEqual([]);
  });

  it("does nothing when DB already matches", () => {
    const plan = planOrgMembershipMigration(
      base({ members: [member()], dbUsers: [{ id: "db1", clerkId: "user_1", clerkOrgId: "org_1" }] })
    );
    expect(plan.fillUserOrg).toEqual([]);
    expect(plan.mismatches).toEqual([]);
  });

  it("reports a mismatch without changing anything", () => {
    const plan = planOrgMembershipMigration(
      base({ members: [member()], dbUsers: [{ id: "db1", clerkId: "user_1", clerkOrgId: "org_9" }] })
    );
    expect(plan.mismatches).toEqual([{ userId: "db1", dbOrgId: "org_9", clerkOrgId: "org_1" }]);
    expect(plan.fillUserOrg).toEqual([]);
  });

  it("reports a second Clerk org for a user just filled as a mismatch", () => {
    const plan = planOrgMembershipMigration(
      base({
        members: [member(), member({ orgId: "org_2" })],
        dbUsers: [{ id: "db1", clerkId: "user_1", clerkOrgId: null }],
      })
    );
    expect(plan.fillUserOrg).toEqual([{ userId: "db1", orgId: "org_1" }]);
    expect(plan.mismatches).toEqual([{ userId: "db1", dbOrgId: "org_1", clerkOrgId: "org_2" }]);
  });

  it("skips house-coach members", () => {
    const plan = planOrgMembershipMigration(
      base({
        members: [member({ houseCoach: true })],
        dbUsers: [{ id: "db1", clerkId: "user_1", clerkOrgId: null }],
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

  it("skips synthetic invites already pending in the DB", () => {
    const plan = planOrgMembershipMigration(
      base({ members: [member()], existingPendingInvites: [{ orgId: "org_1", email: "A@x.com" }] })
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

  it("skips copy invites already pending in the DB and dedupes within the run", () => {
    const inv = { orgId: "org_1", email: "n@x.com", expiresAt: 1, publicMetadata: {} };
    const plan = planOrgMembershipMigration(
      base({
        invites: [inv, inv, { ...inv, email: "old@x.com" }],
        existingPendingInvites: [{ orgId: "org_1", email: "old@x.com" }],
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

  it("running the plan twice against its own output yields an empty plan", () => {
    const input = base({
      clerkOrgs: [{ id: "org_1", name: "One" }],
      members: [member(), member({ clerkUserId: "user_2", primaryEmail: "b@x.com" })],
      invites: [{ orgId: "org_1", email: "c@x.com", expiresAt: 1, publicMetadata: {} }],
      dbUsers: [{ id: "db1", clerkId: "user_1", clerkOrgId: null }],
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
      existingPendingInvites: [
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
