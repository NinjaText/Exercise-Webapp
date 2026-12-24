import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  invFindMany: vi.fn(),
  invFindFirst: vi.fn(),
  invCreate: vi.fn(),
  invUpdate: vi.fn(),
  invUpdateMany: vi.fn(),
  orgFindUnique: vi.fn(),
  getUserList: vi.fn(),
  createInvitation: vi.fn(),
  revokeInvitation: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn(async () => ({
    users: { getUserList: m.getUserList },
    invitations: { createInvitation: m.createInvitation, revokeInvitation: m.revokeInvitation },
  })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findFirst: m.userFindFirst },
    organization: { findUnique: m.orgFindUnique },
    orgInvitation: {
      findMany: m.invFindMany, findFirst: m.invFindFirst, create: m.invCreate, update: m.invUpdate, updateMany: m.invUpdateMany,
    },
  },
}));
vi.mock("@/lib/email/send", async (orig) => ({
  ...(await orig<typeof import("@/lib/email/send")>()),
  sendEmail: m.sendEmail,
}));
vi.mock("@/lib/email/branding", () => ({
  getEmailBranding: vi.fn(async () => ({
    enabled: true, organizationName: "Brand Co", fromName: "Brand Co", replyTo: "hi@brand.co",
  })),
  templateBrand: vi.fn(() => ({ organizationName: "Brand Co" })),
}));

import { createOrgInvitation, revokeOrgInvitation, hashInviteToken, inviteLinkFor } from "@/lib/services/org-invitation.service";

const inviter = { id: "u1", firstName: "Kim", lastName: "Coach" };
const call = (extra: Record<string, unknown> = {}) =>
  createOrgInvitation({ orgId: "org_1", email: " Sam@Example.COM ", invitedBy: inviter, ...extra });

function sentHref(): string {
  const react = m.sendEmail.mock.calls[0][0].react;
  return react.props.acceptUrl as string;
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_APP_URL = "https://app.test";
  m.userFindFirst.mockResolvedValue(null);
  m.invFindMany.mockResolvedValue([]);
  m.invCreate.mockImplementation(async ({ data }) => ({
    id: "inv1", status: "PENDING", createdAt: new Date(1000), ...data,
  }));
  m.invUpdate.mockImplementation(async ({ data }) => ({
    id: "inv1", email: "sam@example.com", status: "PENDING", createdAt: new Date(1000),
    expiresAt: new Date(2000), ...data,
  }));
  m.invUpdateMany.mockResolvedValue({ count: 1 });
  m.orgFindUnique.mockResolvedValue({ name: "Pine Valley" });
  m.getUserList.mockResolvedValue({ data: [] });
  m.createInvitation.mockResolvedValue({ id: "cinv1", url: "https://clerk.test/ticket?t=1" });
  m.revokeInvitation.mockResolvedValue({});
  m.sendEmail.mockResolvedValue(true);
});

describe("createOrgInvitation", () => {
  it("stores sha256 of the token, never the raw token", async () => {
    m.getUserList.mockResolvedValue({ data: [{ id: "c1" }] }); // plain link
    const res = await call();
    expect(res.ok).toBe(true);
    const href = sentHref();
    const token = href.split("/invite/")[1];
    const stored = m.invCreate.mock.calls[0][0].data;
    expect(stored.tokenHash).toBe(hashInviteToken(token));
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(token);
    expect(stored.email).toBe("sam@example.com");
    expect(stored.role).toBe("CLIENT");
    expect(stored.invitedById).toBe("u1");
    expect(stored.expiresAt.getTime() - Date.now()).toBeGreaterThan(29.9 * 86_400_000);
  });

  it("new email: creates a silent Clerk invitation and links its url", async () => {
    const res = await call();
    expect(res).toMatchObject({ ok: true, emailSent: true });
    const arg = m.createInvitation.mock.calls[0][0];
    expect(arg).toMatchObject({
      emailAddress: "sam@example.com", notify: false, ignoreExisting: true, expiresInDays: 30,
    });
    // Clerk copies invitation publicMetadata onto the user forever; nothing reads it.
    expect(arg.publicMetadata).toBeUndefined();
    expect(arg.redirectUrl).toMatch(/^https:\/\/app\.test\/invite\/[A-Za-z0-9_-]+$/);
    expect(m.invUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "inv1" }, data: { clerkInvitationId: "cinv1" },
    }));
    expect(sentHref()).toBe("https://clerk.test/ticket?t=1");
    const mail = m.sendEmail.mock.calls[0][0];
    expect(mail).toMatchObject({
      to: "sam@example.com", subject: "You're invited to join Pine Valley",
      fromName: "Brand Co", replyTo: "hi@brand.co",
    });
    expect(mail.react.props.inviterName).toBe("Kim Coach");
    expect(mail.react.props.orgName).toBe("Pine Valley");
  });

  it("existing Clerk user: no Clerk invitation, links /invite/<token>", async () => {
    m.getUserList.mockResolvedValue({ data: [{ id: "c1" }] });
    await call();
    expect(m.createInvitation).not.toHaveBeenCalled();
    expect(sentHref()).toMatch(/^https:\/\/app\.test\/invite\/[A-Za-z0-9_-]{43}$/);
  });

  it("Clerk createInvitation throws: still ok, links /invite/<token>", async () => {
    m.createInvitation.mockRejectedValue(new Error("boom"));
    const res = await call();
    expect(res.ok).toBe(true);
    expect(sentHref()).toMatch(/^https:\/\/app\.test\/invite\/[A-Za-z0-9_-]{43}$/);
  });

  it("getUserList throws: treated as unknown, plain link", async () => {
    m.getUserList.mockRejectedValue(new Error("boom"));
    const res = await call();
    expect(res.ok).toBe(true);
    expect(m.createInvitation).not.toHaveBeenCalled();
    expect(sentHref()).toContain("/invite/");
  });

  it("re-invite revokes the previous PENDING row and its Clerk ticket", async () => {
    m.invFindMany.mockResolvedValue([
      { id: "old1", clerkInvitationId: "cold1" },
      { id: "old2", clerkInvitationId: null },
    ]);
    await call();
    expect(m.invFindMany.mock.calls[0][0].where).toEqual({
      clerkOrgId: "org_1", email: "sam@example.com", status: "PENDING", id: { lt: "inv1" },
    });
    expect(m.invUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ["old1", "old2"] }, status: "PENDING" },
      data: expect.objectContaining({ status: "REVOKED" }),
    }));
    expect(m.revokeInvitation).toHaveBeenCalledTimes(1);
    expect(m.revokeInvitation).toHaveBeenCalledWith("cold1");
  });

  it("a sibling PENDING row created concurrently is revoked and the new row is not", async () => {
    m.invFindMany.mockResolvedValue([{ id: "race1", clerkInvitationId: "crace" }]);
    await call();
    const where = m.invFindMany.mock.calls[0][0].where;
    expect(where.id).toEqual({ lt: "inv1" });
    const ids = m.invUpdateMany.mock.calls[0][0].where.id.in;
    expect(ids).toEqual(["race1"]);
    expect(ids).not.toContain("inv1");
    expect(m.revokeInvitation).toHaveBeenCalledWith("crace");
  });

  it("only sweeps older siblings, so a newer concurrent row is never revoked", async () => {
    m.invFindMany.mockResolvedValue([]);
    await call();
    const where = m.invFindMany.mock.calls[0][0].where;
    expect(where).toEqual({
      clerkOrgId: "org_1", email: "sam@example.com", status: "PENDING", id: { lt: "inv1" },
    });
    expect(where.id).not.toHaveProperty("gt");
    expect(where.id).not.toHaveProperty("not");
  });

  it("a failing Clerk revoke of the old ticket does not fail the invite", async () => {
    m.invFindMany.mockResolvedValue([{ id: "old1", clerkInvitationId: "cold1" }]);
    m.revokeInvitation.mockRejectedValue(new Error("gone"));
    expect((await call()).ok).toBe(true);
  });

  it("already in this org -> already_member", async () => {
    m.userFindFirst.mockResolvedValue({ role: "CLIENT", clerkOrgId: "org_1" });
    const res = await call();
    expect(res).toMatchObject({ ok: false, error: "already_member" });
    expect(m.invCreate).not.toHaveBeenCalled();
    expect(m.sendEmail).not.toHaveBeenCalled();
  });

  it("trainer / other org's client -> other_account", async () => {
    m.userFindFirst.mockResolvedValue({ role: "TRAINER", clerkOrgId: null });
    expect(await call()).toMatchObject({ ok: false, error: "other_account" });
    m.userFindFirst.mockResolvedValue({ role: "CLIENT", clerkOrgId: "org_2" });
    expect(await call()).toMatchObject({ ok: false, error: "other_account" });
  });

  it("existing org-less client is invitable", async () => {
    m.userFindFirst.mockResolvedValue({ role: "CLIENT", clerkOrgId: null });
    expect((await call()).ok).toBe(true);
  });

  it('"not-an-email" -> invalid_email', async () => {
    const res = await createOrgInvitation({ orgId: "org_1", email: "not-an-email", invitedBy: inviter });
    expect(res).toMatchObject({ ok: false, error: "invalid_email" });
  });

  it("send failure -> ok with emailSent:false", async () => {
    m.sendEmail.mockResolvedValue(false);
    expect(await call()).toMatchObject({ ok: true, emailSent: false });
  });

  it("sendEmail:false option sends nothing", async () => {
    const res = await call({ sendEmail: false });
    expect(res).toMatchObject({ ok: true, emailSent: false });
    expect(m.sendEmail).not.toHaveBeenCalled();
  });

  it("stores the profile and returns the legacy invitation shape", async () => {
    const res = await call({ profile: { firstName: "Sam", lastName: "Lee", phone: "555" } });
    const stored = m.invCreate.mock.calls[0][0].data;
    expect(stored).toMatchObject({ invitedFirstName: "Sam", invitedLastName: "Lee", invitedPhone: "555" });
    if (res.ok) expect(res.invitation).toMatchObject({ id: "inv1", status: "pending" });
  });
});

describe("revokeOrgInvitation", () => {
  it("revokes the invite and sibling PENDING rows of the same email, scoped to that org", async () => {
    m.invFindFirst.mockResolvedValue({ clerkOrgId: "org_1", email: "sam@example.com" });
    m.invFindMany.mockResolvedValue([
      { id: "inv1", clerkInvitationId: "c1" },
      { id: "inv2", clerkInvitationId: null },
    ]);
    const res = await revokeOrgInvitation({ orgId: "org_1", invitationId: "inv1" });
    expect(res).toEqual({ ok: true });
    expect(m.invFindFirst.mock.calls[0][0].where).toEqual({ id: "inv1", clerkOrgId: "org_1" });
    expect(m.invFindMany.mock.calls[0][0].where).toEqual({
      clerkOrgId: "org_1", email: "sam@example.com", status: "PENDING",
    });
    expect(m.invUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ["inv1", "inv2"] }, status: "PENDING" },
      data: expect.objectContaining({ status: "REVOKED" }),
    }));
    expect(m.revokeInvitation).toHaveBeenCalledWith("c1");
  });

  it("returns ok:false for another org's invite and touches nothing", async () => {
    m.invFindFirst.mockResolvedValue(null);
    expect(await revokeOrgInvitation({ orgId: "org_1", invitationId: "x" })).toEqual({ ok: false });
    expect(m.invFindMany).not.toHaveBeenCalled();
    expect(m.invUpdateMany).not.toHaveBeenCalled();
  });
});

describe("inviteLinkFor", () => {
  it("uses the app base url", () => {
    expect(inviteLinkFor("tok")).toBe("https://app.test/invite/tok");
  });
});
