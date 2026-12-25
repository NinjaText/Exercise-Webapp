import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { checkOrgInvitationAcceptable } from "@/lib/services/org-invitation.service";
import { InviteConfirm, InviteStatus } from "../invite-status";

/**
 * Backstop for a user who signed up but never reached /invite/<token>: the
 * app routes them here with the invitation id. No token is needed because
 * acceptance requires the invite email to be one of their VERIFIED Clerk
 * emails. Read-only checks, then a confirmation whose button runs the accept
 * server action: an id alone (visible to trainers) must never enroll anyone
 * on a GET. Status pages never name the invited email or brand with the org.
 */
export default async function InviteAcceptPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  const raw = (await searchParams).id;
  const id = Array.isArray(raw) ? raw[0] : raw;
  if (!id) return <InviteStatus kind="invalid" />;

  const self = `/invite/accept?id=${encodeURIComponent(id)}`;
  const { userId } = await auth();
  if (!userId) redirect(`/sign-in?redirect_url=${encodeURIComponent(self)}`);

  const check = await checkOrgInvitationAcceptable({ invitationId: id, clerkUserId: userId });
  if (check.ok && check.state === "accepted_by_you") {
    redirect(check.onboarded ? "/dashboard" : "/onboarding/client");
  }
  if (check.ok) return <InviteConfirm orgId={check.invitation.clerkOrgId} invitationId={check.invitation.id} />;

  switch (check.reason) {
    case "email_mismatch":
    case "other_account":
      return <InviteStatus kind={check.reason} signOutRedirectUrl={self} />;
    case "expired":
      return <InviteStatus kind="expired" />;
    case "not_pending":
      return <InviteStatus kind="invalid" />;
  }
}
