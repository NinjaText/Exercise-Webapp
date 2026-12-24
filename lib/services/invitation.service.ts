import { prisma } from "@/lib/prisma";

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export interface OrgInvitation {
  id: string;
  email: string;
  status: InvitationStatus;
  createdAt: number;
  expiresAt: number;
}

export async function getOrgInvitations(clerkOrgId: string): Promise<OrgInvitation[]> {
  const rows = await prisma.orgInvitation.findMany({
    where: { clerkOrgId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const now = Date.now();

  return rows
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
