import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ currentUser: vi.fn(), find: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ currentUser: m.currentUser }));
vi.mock("@/lib/services/org-invitation.service", () => ({
  verifiedEmailsOf: (u: { emailAddresses: { emailAddress: string; verification?: { status?: string } }[] }) =>
    u.emailAddresses.filter((e) => e.verification?.status === "verified").map((e) => e.emailAddress.toLowerCase()),
  findPendingInvitationForEmails: m.find,
}));

import { pendingInviteRedirect } from "../pending-invite-redirect";

const clerkUser = (id = "user_1") => ({
  id,
  emailAddresses: [
    { emailAddress: "A@x.com", verification: { status: "verified" } },
    { emailAddress: "b@x.com", verification: { status: "unverified" } },
  ],
});

describe("pendingInviteRedirect", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the accept url for a verified email with a PENDING invite", async () => {
    m.currentUser.mockResolvedValue(clerkUser());
    m.find.mockResolvedValue({ id: "inv_1" });
    expect(await pendingInviteRedirect("user_1")).toBe("/invite/accept?id=inv_1");
    expect(m.find).toHaveBeenCalledWith(["a@x.com"]);
  });

  it("returns null when there is no pending invite", async () => {
    m.currentUser.mockResolvedValue(clerkUser());
    m.find.mockResolvedValue(null);
    expect(await pendingInviteRedirect("user_1")).toBeNull();
  });

  it("returns null when the session user id does not match", async () => {
    m.currentUser.mockResolvedValue(clerkUser("user_2"));
    expect(await pendingInviteRedirect("user_1")).toBeNull();
    expect(m.find).not.toHaveBeenCalled();
  });

  it("returns null and logs on a Clerk error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    m.currentUser.mockRejectedValue(new Error("clerk down"));
    expect(await pendingInviteRedirect("user_1")).toBeNull();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
