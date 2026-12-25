import { auth } from "@clerk/nextjs/server";
import { ConsentedSignUp } from "@/components/auth/consented-sign-up";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ClientOnboardingForm } from "@/components/onboarding/client-onboarding-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { BrandStyle } from "@/components/branding/brand-style";
import { getOrgBranding } from "@/lib/services/branding.service";
import { resolveBranding } from "@/lib/branding/resolve";
import { toViewModel } from "@/lib/branding/types";
import { resolveClientOnboardingOrgId } from "@/lib/branding/client-onboarding";
import { getOrgType } from "@/lib/org-capabilities";
import { pendingInviteRedirect } from "@/lib/orgs/pending-invite-redirect";
import { clerkAuthAppearance } from "@/lib/ui/clerk-appearance";

export default async function ClientOnboardingPage() {
  const { userId } = await auth();

  // Unauthenticated: render Clerk's SignUp so it can consume the __clerk_ticket
  // from the invitation URL and complete account creation inline. The org
  // isn't known yet, so product branding (no lookup).
  if (!userId) {
    return (
      <AuthShell
        branding={toViewModel(resolveBranding(null))}
        headingMode="form"
        headline="Welcome to MIA Performance."
        subhead="Create your account to accept your invitation."
      >
        <ConsentedSignUp routing="hash" forceRedirectUrl="/onboarding/client" appearance={clerkAuthAppearance()} />
      </AuthShell>
    );
  }

  const user = await prisma.user.findUnique({ where: { clerkId: userId } });
  if (user?.onboarded) redirect("/dashboard");

  // Row-less, or org-less CLIENT row: a waiting invitation must be accepted first.
  if (!user || (!user.clerkOrgId && user.role === "CLIENT")) {
    const invite = await pendingInviteRedirect(userId);
    if (invite) redirect(invite);
  }
  // A row-less user with a pending invite was redirected above, so none is left to brand by.
  const onboardingOrgId = resolveClientOnboardingOrgId(user, null);
  const [branding, org] = await Promise.all([
    getOrgBranding(onboardingOrgId),
    onboardingOrgId
      ? prisma.organization.findUnique({ where: { clerkOrgId: onboardingOrgId }, select: { type: true } })
      : Promise.resolve(null),
  ]);
  const brandingVm = toViewModel(branding);
  // Club members get the fitness intake; trainer/clinic clients the rehab one.
  const variant = getOrgType(org) === "CLUB" ? "club" : "clinic";
  const personalizeCopy = branding.enabled
    ? `Complete your profile so ${branding.displayName} can personalize your program.`
    : "Complete your profile so your coach can personalize your program.";

  return (
    <>
      <BrandStyle branding={branding} />
      <AuthShell
        branding={brandingVm}
        size="wide"
        headline="Welcome to MIA Performance."
        subhead={personalizeCopy}
      >
        <ClientOnboardingForm variant={variant} />
      </AuthShell>
    </>
  );
}
