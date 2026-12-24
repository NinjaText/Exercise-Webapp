import Link from "next/link";
import { SignOutButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";
import { AuthShell } from "@/components/auth/auth-shell";
import { BrandStyle } from "@/components/branding/brand-style";
import { prisma } from "@/lib/prisma";
import { getOrgBranding } from "@/lib/services/branding.service";
import { toViewModel } from "@/lib/branding/types";
import { acceptOrgInvitationAction } from "@/actions/org-invitation-actions";

/** The inviting org's own name (branding may be disabled, so displayName can be the product name). */
export async function getInviteOrgName(orgId: string, fallback: string): Promise<string> {
  const org = await prisma.organization.findUnique({ where: { clerkOrgId: orgId }, select: { name: true } });
  return org?.name || fallback;
}

export type InviteStatusKind =
  | "invalid"
  | "revoked"
  | "expired"
  | "accepted"
  | "other_account"
  | "email_mismatch";

const COPY: Record<InviteStatusKind, { headline: string; subhead: string }> = {
  invalid: {
    headline: "This invitation link isn't valid",
    subhead: "Check that you opened the full link from your email, or ask for a new invitation.",
  },
  revoked: {
    headline: "This invitation was cancelled",
    subhead: "Ask the person who invited you to send a new one.",
  },
  expired: {
    headline: "This invitation has expired",
    subhead: "Ask the person who invited you to send a new one.",
  },
  accepted: {
    headline: "This invitation has already been used",
    subhead: "If you accepted it, sign in to continue.",
  },
  other_account: {
    headline: "This email is already linked to another account",
    subhead: "Contact the person who invited you, or contact support if you think this is a mistake.",
  },
  email_mismatch: {
    headline: "This invitation is for a different email",
    subhead: "Sign out, then sign in or create an account with the invited email address.",
  },
};

/**
 * Branded dead-end for an invitation that can't be accepted. `orgId` brands
 * the page only when the visitor holds the invite link; the invited email is
 * only ever passed by callers whose visitor proved the link.
 */
export async function InviteStatus({
  kind,
  orgId = null,
  invitedEmail,
  signedInEmail,
  signOutRedirectUrl,
}: {
  kind: InviteStatusKind;
  orgId?: string | null;
  /** email_mismatch only, and only on the token page. */
  invitedEmail?: string;
  signedInEmail?: string | null;
  /** Where to return after signing out (email_mismatch / other_account). */
  signOutRedirectUrl?: string;
}) {
  const branding = await getOrgBranding(orgId);
  const copy = COPY[kind];
  const showSignOut = kind === "email_mismatch" || kind === "other_account";

  return (
    <>
      <BrandStyle branding={branding} />
      <AuthShell branding={toViewModel(branding)} headline={copy.headline} subhead={copy.subhead}>
        <div className="flex flex-col items-start gap-6">
          {kind === "email_mismatch" && invitedEmail ? (
            <p className="text-body text-muted-foreground">
              This invitation was sent to <span className="font-medium text-foreground">{invitedEmail}</span>
              {signedInEmail ? (
                <>
                  ; you&apos;re signed in as{" "}
                  <span className="font-medium text-foreground">{signedInEmail}</span>
                </>
              ) : null}
              .
            </p>
          ) : null}
          {showSignOut ? (
            <SignOutButton redirectUrl={signOutRedirectUrl}>
              <Button variant="outline" className="w-full sm:w-auto">Sign out</Button>
            </SignOutButton>
          ) : kind === "accepted" ? (
            <Button asChild size="lg">
              <Link href="/sign-in">Sign in</Link>
            </Button>
          ) : null}
        </div>
      </AuthShell>
    </>
  );
}

/**
 * "Join <org>" confirmation for a signed-in invitee who may accept. The
 * button posts the accept server action; nothing is accepted on render.
 */
export async function InviteConfirm({ orgId, invitationId }: { orgId: string; invitationId: string }) {
  const branding = await getOrgBranding(orgId);
  const orgName = await getInviteOrgName(orgId, branding.displayName);
  return (
    <>
      <BrandStyle branding={branding} />
      <AuthShell
        branding={toViewModel(branding)}
        headline={`Join ${orgName}`}
        subhead={`You've been invited to join ${orgName}.`}
      >
        <form action={acceptOrgInvitationAction} className="flex flex-col items-start gap-4">
          <p className="text-body text-muted-foreground">
            Accepting adds your account to {orgName} so they can send you programs and track your progress.
          </p>
          <input type="hidden" name="invitationId" value={invitationId} />
          <Button type="submit" size="lg" className="w-full sm:w-auto">Accept invitation</Button>
        </form>
      </AuthShell>
    </>
  );
}
