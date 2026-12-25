"use client";

import { useEffect } from "react";
import { Loader2 } from "lucide-react";

/**
 * Moves the new member on from /join/<slug>/complete with a full-page
 * navigation. This page is reached by Clerk's forceRedirectUrl as a
 * client-side transition, and continuing that transition (server `redirect()`
 * or `router.replace`) was seen to hang on "Rendering…" in the browser pass.
 * The card-required checkout step also needs a real navigation: it's a route
 * handler that 303s to Stripe on another origin, and as an RSC fetch that
 * fails CORS, Next retries, and two Checkout sessions get created.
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
