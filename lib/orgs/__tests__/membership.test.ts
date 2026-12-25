import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() } },
}));

import { prisma } from "@/lib/prisma";
import { attachUserToOrg } from "../membership";

const clerkUser = {
  id: "clerk_1", firstName: "Clerk", lastName: "Name", imageUrl: "http://img",
  primaryEmailAddressId: "e2",
  emailAddresses: [{ id: "e1", emailAddress: "other@example.com" }, { id: "e2", emailAddress: "sam@example.com" }],
  unsafeMetadata: { legalConsent: { termsVersion: "t1", privacyVersion: "p1", marketingEmails: true } },
  createdAt: 1700000000000,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.user.upsert).mockResolvedValue({ id: "u1" } as any);
});

describe("attachUserToOrg", () => {
  it("creates a CLIENT row with invite profile taking precedence over Clerk names", async () => {
    const res = await attachUserToOrg({
      clerkUser, orgId: "org_a", profile: { firstName: "Invited", phone: "555" },
    });
    expect(res).toMatchObject({ ok: true, created: true });
    const arg = vi.mocked(prisma.user.upsert).mock.calls[0][0] as any;
    expect(arg.where).toEqual({ clerkId: "clerk_1" });
    expect(arg.create).toMatchObject({
      clerkId: "clerk_1", email: "sam@example.com", firstName: "Invited", lastName: "Name",
      phone: "555", imageUrl: "http://img", role: "CLIENT", clerkOrgId: "org_a", onboarded: false,
      termsVersion: "t1", marketingEmailsOptIn: true,
    });
    // email is left to the user.updated webhook: writing it here can collide with
    // another row's unique email (P2002) and fail the join.
    expect(arg.update).toEqual({ clerkOrgId: "org_a", imageUrl: "http://img" });
  });

  it("links an org-less CLIENT without changing role or names", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", role: "CLIENT", clerkOrgId: null } as any);
    const res = await attachUserToOrg({ clerkUser, orgId: "org_a", profile: { firstName: "X" }, onboarded: true });
    expect(res).toMatchObject({ ok: true, created: false });
    const arg = vi.mocked(prisma.user.upsert).mock.calls[0][0] as any;
    expect(arg.update).toEqual({ clerkOrgId: "org_a", imageUrl: "http://img", onboarded: true });
    expect(arg.update.role).toBeUndefined();
    expect(arg.update.firstName).toBeUndefined();
  });

  it("refuses a TRAINER", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", role: "TRAINER", clerkOrgId: null } as any);
    expect(await attachUserToOrg({ clerkUser, orgId: "org_a" })).toEqual({ ok: false, reason: "other_account" });
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("refuses a CLIENT of another org", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", role: "CLIENT", clerkOrgId: "org_b" } as any);
    expect(await attachUserToOrg({ clerkUser, orgId: "org_a" })).toEqual({ ok: false, reason: "other_account" });
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("returns created:false for an existing member of the same org", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", role: "CLIENT", clerkOrgId: "org_a" } as any);
    expect(await attachUserToOrg({ clerkUser, orgId: "org_a" })).toMatchObject({ ok: true, created: false });
  });

  it("returns no_email when the Clerk user has no email", async () => {
    const res = await attachUserToOrg({ clerkUser: { ...clerkUser, emailAddresses: [] }, orgId: "org_a" });
    expect(res).toEqual({ ok: false, reason: "no_email" });
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  describe("P2002 race fallback", () => {
    const p2002 = Object.assign(new Error("dup"), { code: "P2002" });
    beforeEach(() => {
      vi.mocked(prisma.user.upsert).mockRejectedValue(p2002);
    });

    it("refuses when the re-read row is a TRAINER", async () => {
      vi.mocked(prisma.user.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "u1", role: "TRAINER", clerkOrgId: null } as any);
      expect(await attachUserToOrg({ clerkUser, orgId: "org_a" })).toEqual({ ok: false, reason: "other_account" });
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("updates an eligible org-less CLIENT found on re-read", async () => {
      vi.mocked(prisma.user.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "u1", role: "CLIENT", clerkOrgId: null } as any);
      vi.mocked(prisma.user.update).mockResolvedValue({ id: "u1" } as any);
      const res = await attachUserToOrg({ clerkUser, orgId: "org_a" });
      expect(res).toMatchObject({ ok: true, created: false });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { clerkId: "clerk_1" },
        data: { clerkOrgId: "org_a", imageUrl: "http://img" },
      });
    });

    it.each([
      ["an index-name string", "User_clerkId_key"],
      ["a field list", ["clerkId"]],
    ])("retries when the conflict target is clerkId (%s)", async (_label, target) => {
      vi.mocked(prisma.user.upsert).mockRejectedValue(
        Object.assign(new Error("dup"), { code: "P2002", meta: { target } }),
      );
      vi.mocked(prisma.user.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "u1", role: "CLIENT", clerkOrgId: null } as any);
      vi.mocked(prisma.user.update).mockResolvedValue({ id: "u1" } as any);
      expect(await attachUserToOrg({ clerkUser, orgId: "org_a" })).toMatchObject({ ok: true, created: false });
    });

    it.each([
      ["an index-name string", "User_email_key"],
      ["a field list", ["email"]],
    ])("rethrows a unique conflict on another field (%s) without re-reading", async (_label, target) => {
      const emailDup = Object.assign(new Error("dup email"), { code: "P2002", meta: { target } });
      vi.mocked(prisma.user.upsert).mockRejectedValue(emailDup);
      await expect(attachUserToOrg({ clerkUser, orgId: "org_a" })).rejects.toBe(emailDup);
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("rethrows the original error when the re-read finds nothing", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      await expect(attachUserToOrg({ clerkUser, orgId: "org_a" })).rejects.toBe(p2002);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });
});
