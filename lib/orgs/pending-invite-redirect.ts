import { currentUser } from "@clerk/nextjs/server";

/**
 * Backstop for "signed up but never hit /invite": where a signed-in user with a
 * live PENDING invite for one of their verified emails should go to accept it,
 * or null. Never throws. `/invite/accept` must not call this (redirect loop).
 */
export async function pendingInviteRedirect(clerkUserId: string): Promise<string | null> {
  try {
    // Lazy: the service is `server-only`, and this module is reachable from
    // current-user.ts, which client-component test graphs import transitively.
    const { findPendingInvitationForEmails, verifiedEmailsOf } = await import("@/lib/services/org-invitation.service");
    const clerkUser = await currentUser();
    if (!clerkUser || clerkUser.id !== clerkUserId) return null;
    const invite = await findPendingInvitationForEmails(verifiedEmailsOf(clerkUser));
    return invite ? `/invite/accept?id=${invite.id}` : null;
  } catch (err) {
    console.error("pendingInviteRedirect failed:", err);
    return null;
  }
}
