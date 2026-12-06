import type { MemberSubscription, Organization } from "@prisma/client";
import { stripe } from "@/lib/stripe";
import { getOrgBranding } from "@/lib/services/branding.service";
import { toViewModel } from "@/lib/branding/types";
import { BrandStyle } from "@/components/branding/brand-style";
import { AuthShell } from "@/components/auth/auth-shell";
import { PlanCard } from "@/components/billing/plan-card";
import { StatusBanner } from "@/components/billing/status-banner";
import { awaitingFirstCheckout, hasScheduledSubscription, isTrialEligible, trialDaysLeft } from "@/lib/billing/access";
import { DEFAULT_CLUB_TRIAL_DAYS } from "@/lib/stripe-config";
import { formatDate } from "@/lib/utils/dates";
import { pluralize } from "@/lib/utils/formatting";
import { isFreeClub } from "@/lib/clubs/free-club";
import { formatStripeAmount } from "@/lib/utils/money";
import { LIVE_READ_REQUEST_OPTIONS } from "@/lib/payments/connect-config";
import { withLiveReadDeadline } from "@/lib/payments/live-read";
import { getCoachingViewModel } from "@/lib/clubs/coaching-view";
import { memberCoachingLinkLabel } from "@/lib/clubs/coaching-state";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { MemberBillingButtons } from "./member-billing-buttons";

const COACHING_COPY: Record<string, string> = {
  NONE: "Add one-on-one coaching from your club coach.",
  REQUESTED: "Your coaching request is awaiting your coach.",
  ACCEPTED: "Your coach accepted. Start coaching to begin.",
  ACTIVE: "Coaching is active.",
  PAST_DUE: "Coaching is paused. Update your payment to resume.",
  DECLINED: "Your last coaching request wasn't accepted.",
  CANCELED: "Coaching has ended.",
};

export async function MemberBillingView({
  org, sub, reason, userId,
}: { org: Organization; sub: MemberSubscription | null; reason: string | null; userId: string }) {
  // Both Stripe reads in parallel so a slow Stripe costs one deadline, not two.
  const [branding, price, coaching] = await Promise.all([
    getOrgBranding(org.clerkOrgId),
    org.stripePriceId
      ? withLiveReadDeadline(stripe.prices.retrieve(org.stripePriceId, {}, LIVE_READ_REQUEST_OPTIONS)).catch(() => null)
      : null,
    getCoachingViewModel({ id: userId, role: "CLIENT", clerkOrgId: org.clerkOrgId }),
  ]);
  const priceLabel = price?.unit_amount != null
    ? { price: formatStripeAmount(price.unit_amount, price.currency), interval: price.recurring?.interval ?? "month" }
    : null;
  const coachingLink = coaching ? memberCoachingLinkLabel(coaching.status) : null;
  const daysLeft = trialDaysLeft(sub, new Date());
  const isActive = sub?.status === "ACTIVE" || sub?.status === "PAST_DUE";
  // Subscribed during the trial: Stripe starts billing when it ends.
  const scheduled = hasScheduledSubscription(sub);
  // PAST_DUE/UNPAID already have a subscription: fix the card via the portal, don't start a second.
  const hasSubscription = isActive || scheduled || sub?.status === "UNPAID";
  const free = isFreeClub(org);
  // Card-required club, never checked out: the trial starts in Checkout.
  const firstCheckout = awaitingFirstCheckout(sub);
  const trialDays = org.trialDays ?? DEFAULT_CLUB_TRIAL_DAYS;
  const offersTrial = Boolean(sub && isTrialEligible(sub)) && !free;
  const canceled = sub?.status === "CANCELED";

  return (
    <>
      <BrandStyle branding={branding} />
      <AuthShell
        branding={toViewModel(branding)}
        headline={`${branding.displayName} membership`}
        subhead={isActive ? "Your membership is active." : "Manage your membership and billing."}
      >
        <div className="flex flex-col gap-6">
          {/* Below lg AuthShell already shows the page heading above the column. */}
          <h2 className="hidden text-title text-foreground lg:block">Your membership</h2>
          {firstCheckout && !free && (
            <StatusBanner tone="info">
              Start your {trialDays}-day free trial. A card is required, but you won&apos;t be charged until the
              trial ends — cancel any time before then and you pay nothing.
            </StatusBanner>
          )}
          {reason === "canceled_checkout" && (
            <StatusBanner tone="neutral">Checkout was canceled — nothing was charged.</StatusBanner>
          )}
          {reason === "trial_expired" && !firstCheckout && (
            <StatusBanner tone="neutral">
              {canceled
                ? "Your membership has ended. Subscribe to keep training."
                : "Your free trial has ended. Subscribe to keep training."}
            </StatusBanner>
          )}
          {reason === "payment_failed" && (
            <StatusBanner tone="danger">
              Your last payment failed — update your card to restore access.
            </StatusBanner>
          )}
          {daysLeft !== null && (
            <StatusBanner tone="info">
              {pluralize(daysLeft, "day")} left in your free trial.
              {scheduled && sub
                ? sub.cancelAtPeriodEnd
                  ? ` Your trial is canceled and ends ${formatDate(sub.trialEndsAt)} — you won't be charged.`
                  : ` First charge${priceLabel ? ` of ${priceLabel.price}` : ""} on ${formatDate(sub.trialEndsAt)}. Cancel before then in Manage billing and you won't be charged.`
                : null}
            </StatusBanner>
          )}
          <PlanCard
            name={free ? "Membership" : "Monthly membership"}
            price={free ? "Free" : priceLabel?.price}
            cadence={priceLabel ? `/ ${priceLabel.interval}` : undefined}
            billedNote={
              free
                ? "Your club covers your membership."
                : priceLabel
                  ? `Billed ${priceLabel.interval === "month" ? "monthly" : `per ${priceLabel.interval}`}`
                  : undefined
            }
            features={["Your club's training programs", "Workout logging and progress tracking"]}
          >
            <MemberBillingButtons
              canSubscribe={!hasSubscription && Boolean(org.stripePriceId)}
              subscribeLabel={offersTrial ? `Start ${trialDays}-day free trial` : undefined}
              canManage={Boolean(sub?.stripeCustomerId)}
            />
          </PlanCard>
          {coaching && (
            <PlanCard
              name="Coaching"
              price={coaching.priceLabel ?? undefined}
              billedNote={COACHING_COPY[coaching.status ?? "NONE"]}
            >
              <MemberBillingButtons
                canSubscribe={false}
                canManage={coaching.status === "ACTIVE" || coaching.status === "PAST_DUE"}
              />
              {coachingLink && (
                <Button asChild variant="outline" size="lg" className="h-11 w-full">
                  <Link href="/dashboard">{coachingLink}</Link>
                </Button>
              )}
            </PlanCard>
          )}
        </div>
      </AuthShell>
    </>
  );
}
