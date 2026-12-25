/**
 * Pure, browser-safe helper for `app/onboarding/client/page.tsx`. Kept out of
 * the page module itself: a page's exports are constrained by Next's
 * `NextTypesPlugin` (only `default`, `generateMetadata`, etc. are valid page
 * exports — an extra named export fails `next build`'s type check).
 */

/**
 * Which org's branding the client onboarding page shows. Once the DB user
 * exists, its `clerkOrgId` is canonical (clients inherit their trainer's org,
 * same as the platform layout); before that row exists, fall back to the org
 * of the user's pending invitation. Display only.
 */
export function resolveClientOnboardingOrgId(
  dbUser: { clerkOrgId: string | null } | null,
  pendingInviteOrgId: string | null,
): string | null {
  return dbUser ? dbUser.clerkOrgId : pendingInviteOrgId;
}
