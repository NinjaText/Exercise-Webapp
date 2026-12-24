import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { orgInvitation: { findMany: m.findMany } } }));

import { getOrgInvitations } from "@/lib/services/invitation.service";

const day = 86_400_000;
const row = (o: Record<string, unknown>) => ({
  id: "i1", email: "a@x.com", status: "PENDING",
  createdAt: new Date(1_000_000), expiresAt: new Date(Date.now() + day), ...o,
});

describe("getOrgInvitations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps DB rows to the existing OrgInvitation shape and marks past-expiry PENDING as expired", async () => {
    const future = new Date(Date.now() + day);
    const past = new Date(Date.now() - day);
    m.findMany.mockResolvedValue([
      row({ id: "old", createdAt: new Date(1000), expiresAt: past }),
      row({ id: "new", createdAt: new Date(5000), expiresAt: future, email: "b@x.com" }),
      row({ id: "acc", createdAt: new Date(3000), status: "ACCEPTED", expiresAt: past }),
    ]);
    const out = await getOrgInvitations("org_1");
    expect(m.findMany.mock.calls[0][0].where).toEqual({ clerkOrgId: "org_1" });
    expect(out.map((i) => i.id)).toEqual(["new", "acc", "old"]);
    expect(out[0]).toEqual({
      id: "new", email: "b@x.com", status: "pending", createdAt: 5000, expiresAt: future.getTime(),
    });
    expect(out[1].status).toBe("accepted");
    expect(out[2].status).toBe("expired");
  });
});
