import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { ConsentedSignUp } from "@/components/auth/consented-sign-up";
import { AuthShell } from "@/components/auth/auth-shell";
import { BrandStyle } from "@/components/branding/brand-style";
import { getOrgBranding } from "@/lib/services/branding.service";
import { toViewModel } from "@/lib/branding/types";
import { clerkAuthAppearance } from "@/lib/ui/clerk-appearance";
import { checkOrgInvitationAcceptable, findInvitationByToken } from "@/lib/services/org-invitation.service";
import { InviteConfirm, InviteStatus } from "../invite-status";

/**
 * The link in an org invitation email. Signed out: sign up here (Clerk's
 * `__clerk_ticket` from the email button is consumed by ConsentedSignUp) or
 * sign in, then land back on this page. Signed in: read-only checks, then a
 * "Join <org>" confirmation whose button runs the accept server action.
 * Nothing is accepted on render.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const self = `/invite/${token}`;
  const lookup = await findInvitationByToken(token);

  // invalid / revoked / expired: no org branding, nothing about the invite.
  if (!("invitation" in lookup)) return <InviteStatus kind={lookup.state} />;
  const invitation = lookup.invitation;
  const { userId } = await auth();

  if (!userId) {
    if (lookup.state === "accepted") return <InviteStatus kind="accepted" orgId={invitation.clerkOrgId} />;
    const branding = await getOrgBranding(invitation.clerkOrgId);
    return (
      <>
        <BrandStyle branding={branding} />
        <AuthShell
          branding={toViewModel(branding)}
          headingMode="form"
          headline={`Join ${branding.displayName}`}
          subhead="Create your account to accept your invitation."
        >
          <div className="flex flex-col gap-4">
            <ConsentedSignUp
              routing="hash"
              forceRedirectUrl={self}
              signInForceRedirectUrl={self}
              appearance={clerkAuthAppearance()}
            />
            <p className="text-body text-muted-foreground">
              Already have an account?{" "}
              <Link
                href={`/sign-in?redirect_url=${encodeURIComponent(self)}`}
                className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
              >
                Sign in
              </Link>
            </p>
          </div>
        </AuthShell>
      </>
    );
  }

  const check = await checkOrgInvitationAcceptable({ invitationId: invitation.id, clerkUserId: userId });
  if (check.ok && check.state === "accepted_by_you") {
    redirect(check.onboarded ? "/dashboard" : "/onboarding/client");
  }
  if (check.ok) return <InviteConfirm orgId={invitation.clerkOrgId} invitationId={invitation.id} />;

  switch (check.reason) {
    case "email_mismatch": {
      // The visitor holds the token link, so naming the invited email is fine.
      const me = await currentUser();
      const signedInEmail =
        me?.emailAddresses.find((e) => e.id === me.primaryEmailAddressId)?.emailAddress ??
        me?.emailAddresses[0]?.emailAddress ??
        null;
      return (
        <InviteStatus
          kind="email_mismatch"
          orgId={invitation.clerkOrgId}
          invitedEmail={invitation.email}
          signedInEmail={signedInEmail}
          signOutRedirectUrl={self}
        />
      );
    }
    case "other_account":
      return <InviteStatus kind="other_account" orgId={invitation.clerkOrgId} signOutRedirectUrl={self} />;
    case "expired":
      return <InviteStatus kind="expired" orgId={invitation.clerkOrgId} />;
    case "not_pending":
      return (
        <InviteStatus kind={lookup.state === "accepted" ? "accepted" : "invalid"} orgId={invitation.clerkOrgId} />
      );
  }
}
