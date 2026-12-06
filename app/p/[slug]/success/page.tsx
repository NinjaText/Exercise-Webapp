import Link from "next/link";
import type { Metadata } from "next";
import { clerkClient } from "@clerk/nextjs/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandStyle } from "@/components/branding/brand-style";
import { OrgIdentity } from "@/components/branding/org-identity";
import { getOrgBranding } from "@/lib/services/branding.service";
import { toViewModel } from "@/lib/branding/types";
import { brandIconsMetadata } from "@/lib/branding/metadata";
import { stripe } from "@/lib/stripe";
import {
  claimTicketSecondsLeft,
  FULFILLMENT_FAILED_STATUS,
  getPurchaseBySessionId,
  NEEDS_REVIEW_STATUS,
} from "@/lib/services/program-purchase.service";
import { ClaimAccount } from "./claim-account";
import { PendingStatus } from "./pending-status";

/** Shape of a real Checkout Session id; anything else is not looked up at Stripe. */
const CHECKOUT_SESSION_ID_RE = /^cs_(test|live)_[A-Za-z0-9]+$/;

/**
 * Whether Stripe confirms `sessionId` is a paid program checkout. Used only
 * when no ProgramPurchase row exists yet: the row is created by the
 * checkout.session.completed webhook, which usually lands a moment after
 * Stripe redirects the buyer here. A Stripe outage counts as "maybe paid" so
 * the buyer sees the (time-limited) processing state rather than "not found".
 */
async function isPaidProgramCheckout(sessionId: string): Promise<boolean> {
  if (!CHECKOUT_SESSION_ID_RE.test(sessionId)) return false;
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    return (
      session.metadata?.purchaseType === "program" &&
      (session.payment_status === "paid" || session.payment_status === "no_payment_required")
    );
  } catch (err) {
    if ((err as { type?: string })?.type === "StripeInvalidRequestError") return false;
    console.error("success page: checkout session lookup failed", err);
    return true;
  }
}

type View =
  | "notFound"
  | "pending"
  | "failed"
  | "failedFinal"
  | "refunded"
  | "needsReview"
  | "claimed"
  | "signInRequired"
  | "claim";

const HEADINGS: Record<View, { title: string; subtitle: string }> = {
  notFound: { title: "Purchase not found", subtitle: "We couldn't match this link to a payment." },
  pending: { title: "Payment received", subtitle: "Let's get your program set up." },
  failed: { title: "Payment received", subtitle: "Your program isn't ready yet." },
  failedFinal: { title: "Payment received", subtitle: "Your program needs a hand from your coach." },
  refunded: { title: "Purchase refunded", subtitle: "This purchase is no longer active." },
  needsReview: { title: "Payment successful", subtitle: "Let's get your program set up." },
  claimed: { title: "Payment successful", subtitle: "Your account is ready." },
  signInRequired: { title: "Payment successful", subtitle: "Your program is ready." },
  claim: { title: "Payment successful", subtitle: "Let's get your program set up." },
};

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}): Promise<Metadata> {
  const { session_id } = await searchParams;
  const purchase = session_id ? await getPurchaseBySessionId(session_id) : null;
  const branding = await getOrgBranding(purchase?.orgId ?? null);
  return {
    // `absolute`: no app/p layout, so a plain string would get the root
    // "%s | MIA Performance" template appended after the org name.
    // State-neutral: the page may end up showing "not found" or a failure.
    title: { absolute: `Your purchase | ${branding.displayName}` },
    ...brandIconsMetadata(branding),
  };
}

export default async function SuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id } = await searchParams;

  let view: View = "notFound";
  let ticket: string | null = null;
  let buyerEmail: string | null = null;
  let orgId: string | null = null;

  if (session_id) {
    const purchase = await getPurchaseBySessionId(session_id);
    if (purchase) {
      orgId = purchase.orgId;
      if (purchase.status === NEEDS_REVIEW_STATUS) {
        // The buyer's email already belongs to an account that can't be moved
        // into this org (fulfillProgramPurchase). Nothing to claim here.
        view = "needsReview";
      } else if (purchase.status === "FAILED") {
        // Fulfillment threw; the retry cron keeps trying for a while. Don't
        // spin — tell the buyer what's happening and how to get help.
        view = "failed";
      } else if (purchase.status === FULFILLMENT_FAILED_STATUS) {
        view = "failedFinal";
      } else if (purchase.status === "REFUNDED") {
        view = "refunded";
      } else if (purchase.status === "COMPLETED" && purchase.buyerClerkId) {
        if (purchase.accountClaimedAt) {
          view = "claimed";
        } else {
          // This page is public and the checkout email is unverified, so a
          // sign-in ticket is minted ONLY for a Clerk user this purchase
          // created, that has no password yet, within a short window after
          // fulfillment (claimTicketSecondsLeft). Any pre-existing account —
          // or a new one whose window has passed — signs in normally.
          // Within the window a fresh token is minted on every load until
          // the password is set (markProgramPurchaseClaimedAction): a stray
          // duplicate request must not burn the buyer's only token.
          try {
            const clerk = await clerkClient();
            const clerkUser = await clerk.users.getUser(purchase.buyerClerkId);
            const secondsLeft = claimTicketSecondsLeft(purchase, clerkUser);
            if (secondsLeft > 0) {
              const token = await clerk.signInTokens.createSignInToken({
                userId: purchase.buyerClerkId,
                expiresInSeconds: secondsLeft,
              });
              ticket = token.token;
              buyerEmail = purchase.buyerEmail;
            }
          } catch (err) {
            console.error("success page: sign-in token check failed", err);
          }
          view = ticket ? "claim" : "signInRequired";
        }
      } else {
        view = "pending";
      }
    } else if (await isPaidProgramCheckout(session_id)) {
      // Paid, but the webhook hasn't created the row yet: poll (PendingStatus
      // stops on its own and points the buyer at their coach if it never does).
      view = "pending";
    }
  }

  const heading = HEADINGS[view];

  const branding = await getOrgBranding(orgId);
  const brandingVm = toViewModel(branding);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-12">
      <BrandStyle branding={branding} />
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <OrgIdentity branding={brandingVm} surface="light" />
        </div>
        <div className="mb-8 text-center">
          <h1 className="text-title text-foreground">{heading.title}</h1>
          <p className="mt-1 text-body text-muted-foreground">{heading.subtitle}</p>
        </div>

        {view === "notFound" && (
          <Card className="gap-6 py-6 shadow-md">
            <CardHeader>
              <CardTitle>We couldn&apos;t find that purchase</CardTitle>
              <CardDescription>
                If you just completed a payment, please check your email for a login link, or sign in below.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild className="w-full">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {view === "claimed" && (
          <Card className="gap-6 py-6 shadow-md">
            <CardHeader>
              <CardTitle>This account is already set up</CardTitle>
              <CardDescription>Sign in to access your program.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild className="w-full">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {view === "signInRequired" && (
          <Card className="gap-6 py-6 shadow-md">
            <CardHeader>
              <CardTitle>Sign in to access your program</CardTitle>
              <CardDescription>
                Your program has been added to your account. Sign in with the email you used at
                checkout to start. If you never set a password, use &ldquo;Forgot password?&rdquo;
                on the sign-in page.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild className="w-full">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {(view === "failed" || view === "failedFinal") && (
          <Card className="gap-6 py-6 shadow-md">
            <CardHeader>
              <CardTitle>We hit a problem setting up your program</CardTitle>
              <CardDescription>
                {view === "failed"
                  ? "Your payment went through. We're retrying automatically and will email you as soon as your program is ready. If you haven't heard from us within a few hours, please contact your coach."
                  : "Your payment went through, but we couldn't set up your program automatically. Please contact your coach and they'll get you started."}
              </CardDescription>
            </CardHeader>
          </Card>
        )}

        {view === "refunded" && (
          <Card className="gap-6 py-6 shadow-md">
            <CardHeader>
              <CardTitle>This purchase was refunded</CardTitle>
              <CardDescription>
                If you think this is a mistake, please contact your coach.
              </CardDescription>
            </CardHeader>
          </Card>
        )}

        {view === "needsReview" && (
          <Card className="gap-6 py-6 shadow-md">
            <CardHeader>
              <CardTitle>You already have an account</CardTitle>
              <CardDescription>
                This email is registered with an existing account, so we couldn&apos;t add the
                program automatically. Your payment went through — sign in and your coach will
                get it set up for you.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild className="w-full">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {view === "pending" && <PendingStatus />}

        {view === "claim" && ticket && buyerEmail && session_id && (
          <ClaimAccount ticket={ticket} buyerEmail={buyerEmail} sessionId={session_id} />
        )}
      </div>
    </div>
  );
}
