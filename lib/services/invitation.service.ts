import { prisma } from "@/lib/prisma";

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export interface OrgInvitation {
  id: string;
  email: string;
  status: InvitationStatus;
  createdAt: number;
  expiresAt: number;
}

const HISTORY_LIMIT = 100;

/**
 * Every PENDING invite (never capped, so none vanish behind old history) plus
 * the newest 100 non-PENDING rows, newest first.
 */
export async function getOrgInvitations(clerkOrgId: string): Promise<OrgInvitation[]> {
  const [pending, history] = await Promise.all([
    prisma.orgInvitation.findMany({
      where: { clerkOrgId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    }),
    prisma.orgInvitation.findMany({
      where: { clerkOrgId, status: { not: "PENDING" } },
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
    }),
  ]);
  const now = Date.now();

  return [...pending, ...history]
    .map((row) => {
      const stored = row.status.toLowerCase() as InvitationStatus;
      // Expiry is computed at read time; the row is only written lazily.
      const status: InvitationStatus =
        stored === "pending" && row.expiresAt.getTime() < now ? "expired" : stored;
      return {
        id: row.id,
        email: row.email,
        status,
        createdAt: row.createdAt.getTime(),
        expiresAt: row.expiresAt.getTime(),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Unexpired PENDING invites for the org — the seats they hold count against client caps. */
export async function countPendingOrgInvitations(clerkOrgId: string): Promise<number> {
  return prisma.orgInvitation.count({
    where: { clerkOrgId, status: "PENDING", expiresAt: { gt: new Date() } },
  });
}
