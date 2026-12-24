import { SignIn } from "@clerk/nextjs";
import { AuthShell } from "@/components/auth/auth-shell";
import { clerkAuthAppearance } from "@/lib/ui/clerk-appearance";
import { getOrgBranding } from "@/lib/services/branding.service";
import { toViewModel } from "@/lib/branding/types";

export default async function SignInPage() {
  const branding = toViewModel(await getOrgBranding(null));

  return (
    <AuthShell
      branding={branding}
      headingMode="form"
      headline="Welcome back"
      subhead="Sign in to pick up where you left off."
    >
      {/* Default landing is /dashboard, not /onboarding: the platform layout
          already sends a user without a profile to the right onboarding, and
          an onboarded user otherwise sat on a blank /onboarding while its
          redirect ran. A fallback (not force) so a same-origin `redirect_url`
          (e.g. an invitation link) still wins. */}
      <SignIn fallbackRedirectUrl="/dashboard" appearance={clerkAuthAppearance()} />
    </AuthShell>
  );
}
