import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
  clerkClient: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { upsert: vi.fn(), findUnique: vi.fn() },
    clientProfile: { upsert: vi.fn() },
  },
}));
vi.mock("@/lib/services/audit-log.service", () => ({
  logUserAudit: vi.fn(),
  AUDIT_ACTIONS: {},
}));
vi.mock("@/lib/orgs/pending-invite-redirect", () => ({ pendingInviteRedirect: vi.fn() }));
vi.mock("@/lib/stripe", () => ({ stripe: {} }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/org-capabilities.server", () => ({ getCapabilitiesForUser: vi.fn() }));

import { auth, currentUser } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { pendingInviteRedirect } from "@/lib/orgs/pending-invite-redirect";
import { completeClientOnboarding } from "../onboarding-actions";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(currentUser).mockResolvedValue({
    emailAddresses: [{ emailAddress: "m@example.com" }],
    imageUrl: "",
  } as any);
  vi.mocked(prisma.user.upsert).mockResolvedValue({ id: "u1" } as any);
  // Existing row: these tests cover the update branch.
  vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1" } as any);
  vi.mocked(pendingInviteRedirect).mockResolvedValue(null);
});

describe("completeClientOnboarding org preservation", () => {
  it("never writes clerkOrgId on update (the stored org is kept)", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "c1", orgId: "org_session" } as any);
    await completeClientOnboarding({ firstName: "A", lastName: "B" });
    const args = vi.mocked(prisma.user.upsert).mock.calls[0][0] as any;
    expect("clerkOrgId" in args.update).toBe(false);
  });

  it("returns redirectTo instead of creating an org-less client when an invite is pending", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "c1" } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(pendingInviteRedirect).mockResolvedValue("/invite/accept?id=inv_1");
    const res = await completeClientOnboarding({ firstName: "A", lastName: "B" });
    expect(res).toEqual({
      success: false,
      error: "Please accept your invitation first.",
      redirectTo: "/invite/accept?id=inv_1",
    });
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("does not run the backstop for a client that already has an org", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "c1" } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", clerkOrgId: "org_1" } as any);
    await completeClientOnboarding({ firstName: "A", lastName: "B" });
    expect(pendingInviteRedirect).not.toHaveBeenCalled();
    expect(prisma.user.upsert).toHaveBeenCalled();
  });
});
