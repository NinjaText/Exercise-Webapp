import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ findMany: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { orgInvitation: { findMany: m.findMany, count: m.count } } }));

import { countPendingOrgInvitations, getOrgInvitations } from "@/lib/services/invitation.service";

const day = 86_400_000;
const row = (o: Record<string, unknown>) => ({
  id: "i1", email: "a@x.com", status: "PENDING",
  createdAt: new Date(1_000_000), expiresAt: new Date(Date.now() + day), ...o,
});

/** Routes the two findMany queries (PENDING vs history) to separate fixtures. */
function mockRows(pending: unknown[], history: unknown[]) {
  m.findMany.mockImplementation(async (args: { where: { status?: unknown } }) =>
    args.where.status === "PENDING" ? pending : history,
  );
}

describe("getOrgInvitations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps DB rows to the existing OrgInvitation shape and marks past-expiry PENDING as expired", async () => {
    const future = new Date(Date.now() + day);
    const past = new Date(Date.now() - day);
    mockRows(
      [
        row({ id: "old", createdAt: new Date(1000), expiresAt: past }),
        row({ id: "new", createdAt: new Date(5000), expiresAt: future, email: "b@x.com" }),
      ],
      [row({ id: "acc", createdAt: new Date(3000), status: "ACCEPTED", expiresAt: past })],
    );
    const out = await getOrgInvitations("org_1");
    expect(out.map((i) => i.id)).toEqual(["new", "acc", "old"]);
    expect(out[0]).toEqual({
      id: "new", email: "b@x.com", status: "pending", createdAt: 5000, expiresAt: future.getTime(),
    });
    expect(out[1].status).toBe("accepted");
    expect(out[2].status).toBe("expired");
  });

  it("returns every PENDING row uncapped and caps only the non-PENDING history at 100", async () => {
    const history = Array.from({ length: 100 }, (_, i) =>
      row({ id: `h${i}`, status: "REVOKED", createdAt: new Date(10_000 + i) }),
    );
    const pending = [row({ id: "p-old", createdAt: new Date(1) })];
    mockRows(pending, history);

    const out = await getOrgInvitations("org_1");

    const [pendingQ, historyQ] = m.findMany.mock.calls.map((c) => c[0]);
    expect(pendingQ.where).toEqual({ clerkOrgId: "org_1", status: "PENDING" });
    expect(pendingQ.take).toBeUndefined();
    expect(historyQ.where).toEqual({ clerkOrgId: "org_1", status: { not: "PENDING" } });
    expect(historyQ.take).toBe(100);
    expect(historyQ.orderBy).toEqual({ createdAt: "desc" });
    expect(out).toHaveLength(101);
    expect(out.at(-1)).toMatchObject({ id: "p-old", status: "pending" });
  });
});

describe("countPendingOrgInvitations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("counts unexpired PENDING invites for the org", async () => {
    m.count.mockResolvedValue(7);
    const before = Date.now();
    expect(await countPendingOrgInvitations("org_1")).toBe(7);
    const where = m.count.mock.calls[0][0].where;
    expect(where).toMatchObject({ clerkOrgId: "org_1", status: "PENDING" });
    expect(where.expiresAt.gt).toBeInstanceOf(Date);
    expect(where.expiresAt.gt.getTime()).toBeGreaterThanOrEqual(before);
  });
});
