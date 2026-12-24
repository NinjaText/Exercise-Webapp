import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { acceptOrgInvitation } from "@/lib/services/org-invitation.service";
import { InviteStatus } from "../invite-status";

/**
 * Backstop for a user who signed up but never reached /invite/<token>: the
 * app routes them here with the invitation id. No token is needed because
 * acceptance requires the invite email to be one of their VERIFIED Clerk
 * emails. The visitor holds no link, so status pages never name the invited
 * email or brand with the org.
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

  const result = await acceptOrgInvitation({ invitationId: id, clerkUserId: userId });
  if (result.ok) redirect(result.onboarded ? "/dashboard" : "/onboarding/client");

  switch (result.reason) {
    case "email_mismatch":
    case "other_account":
      return <InviteStatus kind={result.reason} signOutRedirectUrl={self} />;
    case "expired":
      return <InviteStatus kind="expired" />;
    case "not_pending":
      return <InviteStatus kind="invalid" />;
  }
}
