/**
 * Routes that skip Clerk's `auth.protect()` in `proxy.ts`.
 *
 * Kept in its own module (not exported from `proxy.ts`) so tests can build
 * the same matcher and prove a route is — or is not — public. Anything not
 * listed here requires a Clerk session.
 */
export const PUBLIC_ROUTES = [
  "/",
  // Marketing pages (app/clubs, app/professionals, app/individuals).
  "/clubs",
  "/professionals",
  "/individuals",
  "/about",
  "/pricing",
  // Audience selection behind every "Start your free trial" CTA.
  "/get-started",
  // Crawler rules (app/robots.ts).
  "/robots.txt",
  // Trial entry points (app/start/*): signed-out visitors are sent to sign-up
  // by the route itself, carrying the chosen plan along.
  "/start/(.*)",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/onboarding(.*)",
  "/api/webhooks(.*)",
  "/api/stripe/webhook",
  // Stripe Connect events (trainer payments). Signed with its own secret.
  "/api/stripe/connect/webhook",
  "/p/(.*)",
  // Contractor referral links: set the attribution cookie, then redirect.
  "/r/(.*)",
  // Club join pages: the code form and Clerk sign-up render before any
  // session exists. /join/<slug>/complete checks auth itself.
  "/join/(.*)",
  // Org invitation links (app/invite/*): the invitee may have no account yet,
  // so sign-up renders here. Accepting checks auth + verified email itself.
  "/invite/(.*)",
  // Admin "Manage club" hand-off: /enter runs before any house-coach session
  // exists and /ended must stay reachable when the session is rejected. The
  // single-use sign-in ticket and the signed club_admin_session marker are the
  // credentials, not a Clerk session.
  "/club-session/(.*)",
  "/api/checkout/program",
  "/privacy",
  "/terms",
  "/consumer-health-data",
  "/account-deleted",
  // Cron endpoints are called by Vercel Cron (no Clerk session) and secure
  // themselves independently via a CRON_SECRET bearer check.
  "/api/cron(.*)",
  // Registered as a Vercel Cron in vercel.json but living outside /api/cron.
  // Same deal: no Clerk session, an `Authorization: Bearer <CRON_SECRET>`
  // header Clerk cannot parse, and its own CRON_SECRET check inside the route.
  "/api/reminders",
  // Unsubscribe links are clicked straight from a mail client, where there is
  // no Clerk session by definition. The opaque token in the URL is the
  // credential, and the route resolves it itself.
  "/api/notifications/unsubscribe",
] as const;
