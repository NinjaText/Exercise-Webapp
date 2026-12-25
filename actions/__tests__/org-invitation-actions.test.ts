import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  accept: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: m.auth }));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/services/org-invitation.service", () => ({ acceptOrgInvitation: m.accept }));

import { acceptOrgInvitationAction } from "@/actions/org-invitation-actions";

const INV_ID = "64b000000000000000000001";
const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ userId: "clerk_1" });
  m.accept.mockResolvedValue({ ok: true, userId: "u1", onboarded: false });
});

describe("acceptOrgInvitationAction", () => {
  it("refuses when signed out: sends to sign-in, never accepts", async () => {
    m.auth.mockResolvedValue({ userId: null });
    await expect(acceptOrgInvitationAction(form({ invitationId: INV_ID }))).rejects.toThrow(
      `REDIRECT:/sign-in?redirect_url=${encodeURIComponent(`/invite/accept?id=${INV_ID}`)}`,
    );
    expect(m.accept).not.toHaveBeenCalled();
  });

  it("passes auth().userId, never a client-supplied user id", async () => {
    await expect(
      acceptOrgInvitationAction(form({ invitationId: INV_ID, clerkUserId: "attacker", userId: "attacker" })),
    ).rejects.toThrow("REDIRECT:");
    expect(m.accept).toHaveBeenCalledWith({ invitationId: INV_ID, clerkUserId: "clerk_1" });
  });

  it("redirects per onboarded state", async () => {
    await expect(acceptOrgInvitationAction(form({ invitationId: INV_ID }))).rejects.toThrow(
      "REDIRECT:/onboarding/client",
    );
    m.accept.mockResolvedValue({ ok: true, userId: "u1", onboarded: true });
    await expect(acceptOrgInvitationAction(form({ invitationId: INV_ID }))).rejects.toThrow("REDIRECT:/dashboard");
  });

  it("on failure returns to the accept page, which shows the status", async () => {
    m.accept.mockResolvedValue({ ok: false, reason: "not_pending" });
    await expect(acceptOrgInvitationAction(form({ invitationId: INV_ID }))).rejects.toThrow(
      `REDIRECT:/invite/accept?id=${INV_ID}`,
    );
  });
});
