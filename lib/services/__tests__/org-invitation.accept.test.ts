import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  invFindUnique: vi.fn(),
  invFindFirst: vi.fn(),
  invUpdateMany: vi.fn(),
  userFindUnique: vi.fn(),
  userFindFirst: vi.fn(),
  orgFindUnique: vi.fn(),
  getUser: vi.fn(),
  attachUserToOrg: vi.fn(),
  ensureMemberSubscription: vi.fn(),
  applyPending: vi.fn(),
  logAudit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn(async () => ({ users: { getUser: m.getUser } })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: m.userFindUnique, findFirst: m.userFindFirst },
    organization: { findUnique: m.orgFindUnique },
    orgInvitation: { findUnique: m.invFindUnique, findFirst: m.invFindFirst, updateMany: m.invUpdateMany },
  },
}));
vi.mock("@/lib/orgs/membership", () => ({ attachUserToOrg: m.attachUserToOrg }));
vi.mock("@/lib/services/club-member.service", () => ({
  ensureMemberSubscription: m.ensureMemberSubscription,
}));
vi.mock("@/lib/services/pending-program-assignment.service", () => ({
  applyPendingAssignmentsForNewClient: m.applyPending,
}));
vi.mock("@/lib/services/audit-log.service", async (orig) => ({
  ...(await orig<typeof import("@/lib/services/audit-log.service")>()),
  logAudit: m.logAudit,
}));

import {
  acceptOrgInvitation,
  checkOrgInvitationAcceptable,
  findInvitationByToken,
  findPendingInvitationForEmails,
  hashInviteToken,
  verifiedEmailsOf,
} from "@/lib/services/org-invitation.service";

const INV_ID = "64b000000000000000000001";
const USER_ID = "64b0000000000000000000aa";

const invite = (over: Record<string, unknown> = {}) => ({
  id: INV_ID,
  clerkOrgId: "org_1",
  email: "sam@example.com",
  role: "CLIENT",
  tokenHash: "h",
  status: "PENDING",
  invitedById: null,
  invitedFirstName: "Sam",
  invitedLastName: "Lee",
  invitedPhone: "555",
  clerkInvitationId: null,
  expiresAt: new Date(Date.now() + 86_400_000),
  acceptedAt: null,
  acceptedUserId: null,
  revokedAt: null,
  createdAt: new Date(1000),
  updatedAt: new Date(1000),
  ...over,
});

const clerkUser = (emails: Array<{ email: string; verified: boolean }>) => ({
  id: "clerk_1",
  firstName: null,
  lastName: null,
  imageUrl: "img",
  primaryEmailAddressId: "e0",
  createdAt: 1,
  emailAddresses: emails.map((e, i) => ({
    id: `e${i}`,
    emailAddress: e.email,
    verification: { status: e.verified ? "verified" : "unverified" },
  })),
});

const dbUser = { id: USER_ID, email: "sam@example.com", role: "CLIENT", onboarded: false, firstName: "Sam", lastName: "Lee", clerkOrgId: "org_1" };
const accept = () => acceptOrgInvitation({ invitationId: INV_ID, clerkUserId: "clerk_1" });

beforeEach(() => {
  vi.clearAllMocks();
  m.invFindUnique.mockResolvedValue(invite());
  m.invUpdateMany.mockResolvedValue({ count: 1 });
  m.userFindUnique.mockResolvedValue(null);
  m.userFindFirst.mockResolvedValue({ id: "trainer1" });
  m.orgFindUnique.mockResolvedValue({ clerkOrgId: "org_1", type: "TRAINER" });
  m.getUser.mockResolvedValue(clerkUser([{ email: "Sam@Example.com", verified: true }]));
  m.attachUserToOrg.mockResolvedValue({ ok: true, user: dbUser, created: true });
  m.ensureMemberSubscription.mockResolvedValue(undefined);
  m.applyPending.mockResolvedValue({ applied: 0, failed: 0 });
});

describe("verifiedEmailsOf", () => {
  it("returns only verified addresses, lower-cased", () => {
    expect(
      verifiedEmailsOf(clerkUser([
        { email: "A@X.com", verified: true },
        { email: "b@x.com", verified: false },
      ])),
    ).toEqual(["a@x.com"]);
  });
});

describe("acceptOrgInvitation", () => {
  it("accepts for a verified matching email: attaches, marks ACCEPTED, audits", async () => {
    const res = await accept();
    expect(res).toEqual({ ok: true, userId: USER_ID, onboarded: false });
    expect(m.attachUserToOrg).toHaveBeenCalledWith({
      clerkUser: expect.objectContaining({ id: "clerk_1" }),
      orgId: "org_1",
      profile: { firstName: "Sam", lastName: "Lee", phone: "555" },
    });
    expect(m.invUpdateMany).toHaveBeenCalledWith({
      where: { id: INV_ID, status: "PENDING" },
      data: { status: "ACCEPTED", acceptedAt: expect.any(Date), acceptedUserId: USER_ID },
    });
    expect(m.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_INVITE_ACCEPTED", orgId: "org_1", actorId: USER_ID }),
    );
  });

  it("email_mismatch when invite email is not among verified emails", async () => {
    m.getUser.mockResolvedValue(clerkUser([{ email: "other@example.com", verified: true }]));
    expect(await accept()).toEqual({ ok: false, reason: "email_mismatch" });

    // Present on the Clerk user but unverified: still a mismatch.
    m.getUser.mockResolvedValue(clerkUser([
      { email: "other@example.com", verified: true },
      { email: "sam@example.com", verified: false },
    ]));
    expect(await accept()).toEqual({ ok: false, reason: "email_mismatch" });

    expect(m.attachUserToOrg).not.toHaveBeenCalled();
    expect(m.invUpdateMany).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it("maps attach no_email to email_mismatch", async () => {
    m.attachUserToOrg.mockResolvedValue({ ok: false, reason: "no_email" });
    expect(await accept()).toEqual({ ok: false, reason: "email_mismatch" });
    expect(m.invUpdateMany).not.toHaveBeenCalled();
  });

  it("idempotent: second accept by the same user returns ok without re-attaching", async () => {
    m.invFindUnique.mockResolvedValue(invite({ status: "ACCEPTED", acceptedUserId: USER_ID }));
    m.userFindUnique.mockResolvedValue({ id: USER_ID, onboarded: true });
    expect(await accept()).toEqual({ ok: true, userId: USER_ID, onboarded: true });
    expect(m.getUser).not.toHaveBeenCalled();
    expect(m.attachUserToOrg).not.toHaveBeenCalled();
    expect(m.invUpdateMany).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it("ACCEPTED by a different user is not_pending", async () => {
    m.invFindUnique.mockResolvedValue(invite({ status: "ACCEPTED", acceptedUserId: "64b0000000000000000000bb" }));
    m.userFindUnique.mockResolvedValue({ id: USER_ID, onboarded: true });
    expect(await accept()).toEqual({ ok: false, reason: "not_pending" });
    expect(m.attachUserToOrg).not.toHaveBeenCalled();
  });

  it("not_pending for REVOKED; expired writes EXPIRED", async () => {
    m.invFindUnique.mockResolvedValue(invite({ status: "REVOKED" }));
    expect(await accept()).toEqual({ ok: false, reason: "not_pending" });
    expect(m.invUpdateMany).not.toHaveBeenCalled();

    m.invFindUnique.mockResolvedValue(invite({ expiresAt: new Date(Date.now() - 1000) }));
    expect(await accept()).toEqual({ ok: false, reason: "expired" });
    expect(m.invUpdateMany).toHaveBeenCalledWith({
      where: { id: INV_ID, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
    expect(m.attachUserToOrg).not.toHaveBeenCalled();
  });

  it("not_pending for a missing invite, a malformed id, or a non-CLIENT invite", async () => {
    m.invFindUnique.mockResolvedValue(null);
    expect(await accept()).toEqual({ ok: false, reason: "not_pending" });

    m.invFindUnique.mockResolvedValue(invite({ role: "TRAINER" }));
    expect(await accept()).toEqual({ ok: false, reason: "not_pending" });

    m.invFindUnique.mockClear();
    expect(await acceptOrgInvitation({ invitationId: "nope", clerkUserId: "clerk_1" })).toEqual({
      ok: false,
      reason: "not_pending",
    });
    expect(m.invFindUnique).not.toHaveBeenCalled();
    expect(m.attachUserToOrg).not.toHaveBeenCalled();
  });

  it("other_account passes through and leaves invite PENDING", async () => {
    m.attachUserToOrg.mockResolvedValue({ ok: false, reason: "other_account" });
    expect(await accept()).toEqual({ ok: false, reason: "other_account" });
    expect(m.invUpdateMany).not.toHaveBeenCalled();
    expect(m.ensureMemberSubscription).not.toHaveBeenCalled();
    expect(m.applyPending).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it("club org → ensureMemberSubscription; trainer org → applyPendingAssignmentsForNewClient; failures there still return ok", async () => {
    const club = { clerkOrgId: "org_1", type: "CLUB" };
    m.orgFindUnique.mockResolvedValue(club);
    expect((await accept()).ok).toBe(true);
    expect(m.ensureMemberSubscription).toHaveBeenCalledWith(USER_ID, club);

    vi.clearAllMocks();
    m.orgFindUnique.mockResolvedValue({ clerkOrgId: "org_1", type: "TRAINER" });
    m.userFindFirst.mockResolvedValue({ id: "trainer1" });
    expect((await accept()).ok).toBe(true);
    expect(m.ensureMemberSubscription).not.toHaveBeenCalled();
    expect(m.userFindFirst).toHaveBeenCalledWith({
      where: { clerkOrgId: "org_1", role: "TRAINER" },
      select: { id: true },
    });
    expect(m.applyPending).toHaveBeenCalledWith("trainer1", "sam@example.com", USER_ID);

    vi.clearAllMocks();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    m.orgFindUnique.mockResolvedValue(club);
    m.ensureMemberSubscription.mockRejectedValue(new Error("stripe down"));
    m.applyPending.mockRejectedValue(new Error("db down"));
    expect(await accept()).toEqual({ ok: true, userId: USER_ID, onboarded: false });
    expect(m.invUpdateMany).toHaveBeenCalled();
    err.mockRestore();
  });

  it("claims before follow-ups: follow-ups and audit are not run when the claim count is 0", async () => {
    m.invUpdateMany.mockResolvedValue({ count: 0 });
    m.invFindUnique
      .mockResolvedValueOnce(invite())
      .mockResolvedValueOnce({ status: "ACCEPTED", acceptedUserId: USER_ID });
    // A concurrent accept by this same user won the claim: still ok.
    expect(await accept()).toEqual({ ok: true, userId: USER_ID, onboarded: false });
    expect(m.ensureMemberSubscription).not.toHaveBeenCalled();
    expect(m.applyPending).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it("concurrent claim lost to a revoke returns not_pending", async () => {
    m.orgFindUnique.mockResolvedValue({ clerkOrgId: "org_1", type: "CLUB" });
    m.invUpdateMany.mockResolvedValue({ count: 0 });
    m.invFindUnique
      .mockResolvedValueOnce(invite())
      .mockResolvedValueOnce({ status: "REVOKED", acceptedUserId: null });
    expect(await accept()).toEqual({ ok: false, reason: "not_pending" });
    expect(m.ensureMemberSubscription).not.toHaveBeenCalled();
    expect(m.applyPending).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it("runs follow-ups only after the ACCEPTED claim", async () => {
    m.orgFindUnique.mockResolvedValue({ clerkOrgId: "org_1", type: "CLUB" });
    await accept();
    const claimAt = m.invUpdateMany.mock.invocationCallOrder[0];
    expect(m.ensureMemberSubscription.mock.invocationCallOrder[0]).toBeGreaterThan(claimAt);
    expect(m.applyPending.mock.invocationCallOrder[0]).toBeGreaterThan(claimAt);
    expect(m.logAudit.mock.invocationCallOrder[0]).toBeGreaterThan(claimAt);
  });

  it("throws when the Clerk user cannot be fetched", async () => {
    m.getUser.mockRejectedValue(new Error("not found"));
    await expect(accept()).rejects.toThrow("not found");
    expect(m.invUpdateMany).not.toHaveBeenCalled();
  });
});

describe("checkOrgInvitationAcceptable (read-only)", () => {
  const check = () => checkOrgInvitationAcceptable({ invitationId: INV_ID, clerkUserId: "clerk_1" });
  const noWrites = () => {
    expect(m.invUpdateMany).not.toHaveBeenCalled();
    expect(m.attachUserToOrg).not.toHaveBeenCalled();
    expect(m.ensureMemberSubscription).not.toHaveBeenCalled();
    expect(m.applyPending).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  };

  it("ready for a verified matching email, with no writes", async () => {
    const row = invite();
    m.invFindUnique.mockResolvedValue(row);
    expect(await check()).toEqual({ ok: true, state: "ready", invitation: row });
    noWrites();
  });

  it("same reasons as accept, still with no writes (expired is not written)", async () => {
    m.invFindUnique.mockResolvedValue(invite({ expiresAt: new Date(Date.now() - 1000) }));
    expect(await check()).toEqual({ ok: false, reason: "expired" });

    m.invFindUnique.mockResolvedValue(invite());
    m.getUser.mockResolvedValue(clerkUser([{ email: "sam@example.com", verified: false }]));
    expect(await check()).toEqual({ ok: false, reason: "email_mismatch" });

    m.getUser.mockResolvedValue(clerkUser([{ email: "sam@example.com", verified: true }]));
    m.userFindUnique.mockResolvedValue({ role: "TRAINER", clerkOrgId: "org_9" });
    expect(await check()).toEqual({ ok: false, reason: "other_account" });

    m.invFindUnique.mockResolvedValue(invite({ status: "REVOKED" }));
    expect(await check()).toEqual({ ok: false, reason: "not_pending" });
    noWrites();
  });

  it("accepted_by_you when this user already accepted", async () => {
    m.invFindUnique.mockResolvedValue(invite({ status: "ACCEPTED", acceptedUserId: USER_ID }));
    m.userFindUnique.mockResolvedValue({ id: USER_ID, onboarded: true });
    expect(await check()).toEqual({ ok: true, state: "accepted_by_you", userId: USER_ID, onboarded: true });
    noWrites();
  });
});

describe("findInvitationByToken", () => {
  it("never writes", async () => {
    m.invFindUnique.mockResolvedValue(invite({ expiresAt: new Date(Date.now() - 1) }));
    await findInvitationByToken("tok");
    expect(m.invUpdateMany).not.toHaveBeenCalled();
  });

  it("findInvitationByToken maps unknown hash → invalid", async () => {
    m.invFindUnique.mockResolvedValue(null);
    expect(await findInvitationByToken("tok")).toEqual({ state: "invalid" });
    expect(m.invFindUnique).toHaveBeenCalledWith({ where: { tokenHash: hashInviteToken("tok") } });
  });

  it("maps each status to its state", async () => {
    const row = invite();
    m.invFindUnique.mockResolvedValue(row);
    expect(await findInvitationByToken("tok")).toEqual({ state: "valid", invitation: row });

    m.invFindUnique.mockResolvedValue(invite({ status: "REVOKED" }));
    expect(await findInvitationByToken("tok")).toEqual({ state: "revoked" });

    m.invFindUnique.mockResolvedValue(invite({ status: "EXPIRED" }));
    expect(await findInvitationByToken("tok")).toEqual({ state: "expired" });

    m.invFindUnique.mockResolvedValue(invite({ expiresAt: new Date(Date.now() - 1) }));
    expect(await findInvitationByToken("tok")).toEqual({ state: "expired" });

    const accepted = invite({ status: "ACCEPTED", acceptedUserId: USER_ID });
    m.invFindUnique.mockResolvedValue(accepted);
    expect(await findInvitationByToken("tok")).toEqual({ state: "accepted", invitation: accepted });

    m.invFindUnique.mockResolvedValue(invite({ role: "TRAINER" }));
    expect(await findInvitationByToken("tok")).toEqual({ state: "invalid" });
  });

  it("treats an empty token as invalid without a lookup", async () => {
    expect(await findInvitationByToken("")).toEqual({ state: "invalid" });
    expect(m.invFindUnique).not.toHaveBeenCalled();
  });
});

describe("findPendingInvitationForEmails", () => {
  it("findPendingInvitationForEmails ignores expired and picks newest", async () => {
    const row = invite();
    m.invFindFirst.mockResolvedValue(row);
    expect(await findPendingInvitationForEmails([" Sam@Example.com ", "b@x.com"])).toBe(row);
    expect(m.invFindFirst).toHaveBeenCalledWith({
      where: {
        email: { in: ["sam@example.com", "b@x.com"] },
        status: "PENDING",
        role: "CLIENT",
        expiresAt: { gt: expect.any(Date) },
      },
      orderBy: { createdAt: "desc" },
    });
  });

  it("returns null without a query for no emails", async () => {
    expect(await findPendingInvitationForEmails([])).toBeNull();
    expect(m.invFindFirst).not.toHaveBeenCalled();
  });
});
