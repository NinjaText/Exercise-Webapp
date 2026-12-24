"use client";

import { useEffect } from "react";
import { Loader2 } from "lucide-react";

/**
 * Full-page navigation to `href`. Used for the card-required club checkout
 * step, which is a route handler that 303s to Stripe on another origin. A
 * server `redirect()` from this page can be served as a client-side RSC
 * navigation (Clerk's forceRedirectUrl), where that cross-origin 303 fails
 * CORS and Next retries with a hard navigation, running the handler twice and
 * creating two Checkout sessions. A hard navigation hits it exactly once.
 */
export function HardNavigate({ href }: { href: string }) {
  useEffect(() => {
    window.location.assign(href);
  }, [href]);

  return (
    <div
      role="status"
      className="flex min-h-dvh items-center justify-center gap-2 bg-surface text-body text-muted-foreground"
    >
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      Setting up your account…
    </div>
  );
}
