import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

/**
 * Whether the signed-in visitor of /join/<slug> already belongs to that club.
 * A member who re-opens the invite link (from an email, a bookmark) should be
 * told so and pointed at their dashboard, not asked for an access code again.
 * Null when signed out or in some other org.
 */
export async function getExistingClubMember(clubClerkOrgId: string): Promise<{ firstName: string } | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { clerkId: userId },
    select: { firstName: true, clerkOrgId: true, isActive: true },
  });
  if (!user || user.isActive === false || user.clerkOrgId !== clubClerkOrgId) return null;
  return { firstName: user.firstName };
}
