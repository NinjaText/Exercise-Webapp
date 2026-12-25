# Org memberships, roles and invitations in our database (Clerk = auth only)

Date: 2026-12-24 · Status: draft for approval

## Why

Every trainer org and every club is a Clerk Organization. Clerk's free plan caps
each org at **20 members** (`ORG_MEMBER_LIMIT`, `lib/clerk-org-limits.ts`), and
lifting it requires Clerk's B2B add-on (≈$100/mo) plus $1/org/month past 100
orgs. The cap blocks trainers with >20 clients *and* clubs with >20 members.

Goal: keep Clerk for sign-in only (users, passwords, sessions, email
verification) and make our MongoDB the sole source of truth for which org a
user belongs to, their role, and invitations — with no change to anyone's
account and no re-registration.

## Goals

- No per-org member limit anywhere in the app.
- No calls to `clerkClient().organizations.*`, no reads of `auth().orgId` /
  `orgRole`, no `setActive` / `useOrganizationList` in app code.
- Invitations stored in our DB, sent through our Resend pipeline with org
  branding, and still giving new invitees a one-click, email-pre-verified
  sign-up (approach B below).
- Existing users, orgs, clients, club members, house coaches, pending
  invitations and in-flight program purchases keep working through the cutover.

## Non-goals

- Multi-org membership. The app already enforces **one org per user**
  (`User.clerkOrgId`; `canAssignPurchaseTo`, `enrollClubMember` refuse to move a
  user between orgs). That stays.
- New roles/permissions. Roles remain `User.role` (TRAINER/CLIENT) + house-coach
  link + super-admin flag; none of these come from Clerk org roles today.
- Renaming `clerkOrgId` across the codebase (~350 refs). Optional later via
  Prisma `@map`; not part of this work.
- Leaving Clerk or changing sign-in UI.

## Anti-goals (failure even if it "works")

- Any existing user forced to sign up again, re-verify, or loses access/data.
- An invitation that can be accepted by someone other than the invited email.
- An invite flow that silently re-homes an existing trainer or another org's
  client (must keep today's `canAssignPurchaseTo` rule).
- Org-unbranded Clerk invitation emails (that's approach C, rejected).

## Approaches considered

- **A. DB invitations, plain link.** Our email links to `/invite/<token>`; the
  invitee signs up normally and types Clerk's email code. Simplest; zero Clerk
  invitation use; one extra step vs today.
- **B. DB invitations + silent Clerk *application* invitation ticket — CHOSEN.**
  Same as A, but for emails with no Clerk account we also create
  `clerkClient().invitations.createInvitation({ notify: false, ... })` and put
  its returned `url` (which carries `__clerk_ticket`) in our email. Application
  invitations are not org invitations: no member cap, no B2B billing. Keeps
  today's one-click verified sign-up. DB is authoritative; the Clerk ticket is
  only a sign-up convenience.
- **C. Clerk application invitations with `notify: true`.** Least code, but
  Clerk-branded emails and Clerk owns the email. Rejected.

User picked B.

## Current state (what touches Clerk orgs)

| Concern | Files |
|---|---|
| Create org | `actions/onboarding-actions.ts:88`, `lib/services/club.service.ts:261` (+ rollback `deleteClerkOrg`) |
| Add member directly | `lib/services/club-member.service.ts:41`, `house-coach.service.ts:86`, `program-purchase.service.ts:192` |
| Remove member | `lib/services/club-ownership.service.ts:22` |
| Rename org in Clerk | `actions/organization-actions.ts:97`, `club.service.ts:362`; mirrored back by `organization.updated` webhook |
| Lazy org backfill from Clerk | `lib/services/organization.service.ts:49` |
| Invitations | `actions/invite-client-action.ts`, `actions/bulk-invite-action.ts`, `actions/invitation-actions.ts` (list/revoke/resend), `lib/services/invitation.service.ts`; consumed by `lib/billing/client-limit.ts` (pending invites count toward plan cap), `components/shared/invitations-table.tsx`, `components/admin/admin-invitations-dialog.tsx`, `components/clients/add-client-dialog.tsx`, `components/admin/admin-bulk-invite-dialog.tsx` |
| Invite acceptance → DB user | `app/api/webhooks/clerk/route.ts` `organizationMembership.created` (creates CLIENT row, invite metadata, club trial, pending program assignments) and `.deleted` |
| Session org reads | `lib/current-user.ts` (routing + auto-sync), `app/(platform)/layout.tsx`, `app/onboarding/page.tsx`, `app/onboarding/client/page.tsx` + `lib/branding/client-onboarding.ts`, `actions/onboarding-actions.ts` (42, 223), `app/(platform)/programs/upload/page.tsx`, `programs/new`, `programs/[id]/edit`, `clients/[id]`, `actions/program-actions.ts:1044` (fallback only) |
| Activate org client-side | `app/join/[slug]/complete/activate-org.tsx` |
| Admin org list | `lib/services/admin.service.ts:49` `listClerkOrganizations` (3 admin global-program pages) |
| Member cap constant | `lib/clerk-org-limits.ts` |

## Design

### 1. Org identity

- Existing orgs keep their `clerkOrgId` value (`org_…`). All tenant data keeps
  working untouched.
- New orgs get an app-generated id in the same shape: `org_` + 27 chars of
  crypto-random base62 (helper `newOrgId()` in `lib/orgs/org-id.ts`). Same
  format avoids any code/UI that assumes the prefix and makes collisions with
  Clerk ids practically impossible. `Organization.clerkOrgId` is already
  `@unique`, which guards collisions.
- Org name lives only in `Organization.name`. Renames stop writing to Clerk.
  The `organization.updated` webhook branch is removed.
- `getOrganization()` lazy backfill from Clerk: kept **only** as a read-fallback
  during the transition (orgs created before the Organization model). The
  migration script (§7) guarantees every org has a row; after that the fallback
  is deleted and a missing row is a hard error.

### 2. Membership & roles

- Membership = `User.clerkOrgId` (unchanged). Role = `User.role` (unchanged).
  House coach = `Organization.houseCoachUserId` + Clerk user
  `publicMetadata.houseCoach` (unchanged; that's user metadata, not org).
- All `createOrganizationMembership` / `deleteOrganizationMembership` calls are
  removed; the DB writes they sit next to already do the real work.
- New shared helper `lib/orgs/membership.ts`:
  - `attachUserToOrg({ clerkUserId, orgId, role, profile? })` — the single
    place that upserts a `User` into an org, enforcing `canAssignPurchaseTo`
    (no re-homing of trainers or other orgs' clients). Used by invite
    acceptance, club enroll, program purchase.
  - `detachUserFromOrg(userId, orgId)` — nulls `clerkOrgId` only if it still
    equals `orgId`.

### 3. Invitation model

```prisma
enum OrgInvitationStatus { PENDING ACCEPTED REVOKED EXPIRED }

model OrgInvitation {
  id                String              @id @default(auto()) @map("_id") @db.ObjectId
  clerkOrgId        String              // org being joined
  email             String              // lower-cased, trimmed
  role              UserRole            @default(CLIENT)
  tokenHash         String              @unique // sha256(token); raw token only in the email link
  status            OrgInvitationStatus @default(PENDING)
  invitedById       String?             @db.ObjectId // User who sent it (null = system/migrated)
  invitedFirstName  String?
  invitedLastName   String?
  invitedPhone      String?
  clerkInvitationId String?             // silent Clerk application invitation, if one was created
  expiresAt         DateTime
  acceptedAt        DateTime?
  acceptedUserId    String?             @db.ObjectId
  revokedAt         DateTime?
  createdAt         DateTime            @default(now())
  updatedAt         DateTime            @updatedAt

  @@index([clerkOrgId, status])
  @@index([email, status])
}
```

- Expiry: 30 days (Clerk org invites were 30 days). "Expired" is computed at
  read time (`status = PENDING && expiresAt < now`) and written lazily.
- At most one PENDING invite per (org, email): re-inviting/resending revokes the
  old row (and its Clerk ticket) and creates a fresh one with a new token.
- Only `role = CLIENT` invitations are created today (all current call sites
  invite `org:member`). The field exists so trainer/staff invites don't need a
  schema change later; accepting a non-CLIENT invite is out of scope and
  rejected.

### 4. Sending an invitation (`lib/services/org-invitation.service.ts`)

`createOrgInvitation({ orgId, email, invitedBy, profile? })`:

1. Validate + normalize email; refuse if a `User` with that email is already in
   this org (`already_member`), or is a trainer / another org's client
   (`other_account`, same rule as today's webhook).
2. Revoke any PENDING invite for (org, email).
3. Generate a 32-byte random token; store `sha256(token)`.
4. Link target: `${APP_URL}/invite/${token}`.
   - If **no Clerk user** has that email: create
     `invitations.createInvitation({ emailAddress, notify: false, ignoreExisting: true, redirectUrl: inviteLink, expiresInDays: 30, publicMetadata: { orgInvitationId } })`
     and use its returned `url` (Clerk's ticket URL that lands on `redirectUrl`
     with `__clerk_ticket`) as the email's button link. Store
     `clerkInvitationId`.
   - If a Clerk user already exists, or the Clerk call fails, or `url` is
     missing: the button links straight to `inviteLink` (approach A fallback —
     still works, invitee just signs in / verifies normally). Clerk failure
     never fails the invite.
5. Send the branded email via existing `sendEmail` with a new
   `org-invitation.tsx` template (org branding from `lib/email/branding.ts`;
   inviter name; org name; button; expiry note).
6. Audit `USER_INVITED` as today.

Callers rewired: `inviteClientAction`, `bulkInviteAction`,
`resendInvitationAction`; `revokeInvitationAction` → `revokeOrgInvitation`
(marks REVOKED, best-effort `invitations.revokeInvitation(clerkInvitationId)`).
`getOrgInvitations()` reads the DB and keeps its current `OrgInvitation`
return shape (`id`, `email`, `status` lower-case, `createdAt`/`expiresAt` as
epoch ms) so `invitations-table`, admin dialog and `client-limit.ts` keep
working unchanged. `client-limit.ts` counting of pending invites stays.

### 5. Accepting an invitation — `app/invite/[token]/page.tsx`

- Look up by `sha256(token)`. Invalid / revoked / expired / accepted-by-someone
  -else → branded status page with a clear message (no sign-up form).
- **Signed out:** render the existing `ConsentedSignUp` (consumes
  `__clerk_ticket` when present; consent checkboxes preserved), with
  `forceRedirectUrl=/invite/<token>`, plus a "Already have an account? Sign in"
  link to `/sign-in?redirect_url=/invite/<token>`. Org-branded shell.
- **Signed in:** server-side `acceptOrgInvitation(token, clerkUserId)`:
  1. The Clerk user's **verified** email addresses must include the invite
     email (case-insensitive). Otherwise show "This invitation was sent to
     x@…; you're signed in as y@…" with a sign-out link. No acceptance.
  2. `attachUserToOrg` with role CLIENT and invite profile (name/phone seed,
     consent fields from Clerk user) — exactly the fields the
     `organizationMembership.created` webhook writes today.
  3. Club orgs: `ensureMemberSubscription`; trainer orgs:
     `applyPendingAssignmentsForNewClient` (both best-effort, as today).
  4. Mark invite ACCEPTED (`acceptedAt`, `acceptedUserId`) in the same step;
     acceptance is idempotent (re-visiting an invite you accepted just
     redirects).
  5. Redirect to `/onboarding/client` (not onboarded) or `/dashboard`.
- Audit `USER_INVITE_ACCEPTED` (new audit action) for the org.

**Backstop for "signed up but never hit /invite":** routing that used
`auth().orgId` ("came via invitation → client path") now uses
`findPendingInvitationForEmail(verifiedEmails)`. If a signed-in user has no DB
row and a valid pending invite exists for one of their verified emails,
`getCurrentUser`, the platform layout, and `/onboarding` redirect to
`/invite/<id-based accept route>` — implemented as
`/invite/accept?id=<invitationId>`, which performs the same checks (verified
email match) and needs no token because email ownership is proven by Clerk.

### 6. Removing session-org dependencies

- `lib/current-user.ts`: drop the `orgId` auto-sync block and the
  `orgId`-based routing (replaced by pending-invite backstop).
- `app/(platform)/layout.tsx`, `app/onboarding/page.tsx`,
  `actions/onboarding-actions.ts` (`completeTrainerOnboarding`,
  line 223 action): replace `orgId && orgRole !== "org:admin"` with "has a
  pending invite for a verified email" (and, as today, an existing CLIENT row).
- `app/onboarding/client/page.tsx` + `resolveClientOnboardingOrgId`: branding
  org = DB user's org, else the pending invite's org, else none.
- `programs/upload`, `programs/new`, `programs/[id]/edit`, `clients/[id]`,
  `exercises/page.tsx`, `exercises/[id]/page.tsx`,
  `exercises/[id]/edit/page.tsx`, `analytics/page.tsx`,
  `program-actions.ts:1044`: drop the `sessionOrgId` fallback; use
  `user.clerkOrgId`. (Builder: grep `auth()` for any other `orgId` read.)
- `completeClientOnboarding` (`actions/onboarding-actions.ts` ~223): must not
  create an org-less CLIENT when the user has a pending invite — accept it
  first (backstop) — and otherwise keeps its current behaviour.
- Delete `app/join/[slug]/complete/activate-org.tsx` and its usage.
- `completeTrainerOnboarding`: create org with `newOrgId()` and DB row only.
- `club.service.ts` create: `newOrgId()`; drop `deleteClerkOrg` rollback (DB
  rollback only). House-coach Clerk *user* creation stays (it's a user).
- `admin.service.ts`: `listClerkOrganizations` → `listOrganizations()` from DB
  (all orgs, not capped at 100); update the 3 admin pages' imports/types.
- Clerk webhook: delete `organizationMembership.deleted` and
  `organization.updated` branches and `resolveInviteMetadata`; reduce
  `organizationMembership.created` to the transitional handler in §7. Keep
  `user.updated`, `user.deleted`, `session.*`.
- Delete `lib/clerk-org-limits.ts` (and its use in the live-keys migration
  scripts — those scripts are historical; leave them compiling by inlining the
  constant there).

### 7. Migration & rollout (no user-facing change)

Script `lib/db/scripts/migrate-org-memberships-to-db.ts`, dry-run by default,
`--apply` to write, idempotent (safe to re-run after deploy), prints a report:

1. **Orgs:** for every Clerk org (paginate fully), ensure an `Organization`
   row exists (create with Clerk name if missing).
2. **Memberships:** for every Clerk membership, compare with
   `User.clerkOrgId`.
   - DB row with null `clerkOrgId` → fill it (what `getCurrentUser` does
     lazily today).
   - **Clerk member with no DB row** (accepted an invite but never got a row) →
     create a PENDING `OrgInvitation` for their primary email
     (`invitedById = null`, no email sent). The pending-invite backstop (§5)
     then routes them to the client path on next sign-in, exactly as
     `auth().orgId` does today. *(Builder-review call.)*
   - **Mismatch** (Clerk org X, DB org Y) → report only. The DB is already what
     the app uses today, so nothing changes for that user.
3. **Pending invitations:** for every pending Clerk org invitation, create a DB
   `OrgInvitation` (email, org, invite metadata, same expiry,
   `clerkInvitationId = null`). **Do not revoke** the Clerk org invitation —
   the link in the invitee's inbox must keep working (see transitional
   handler below). No new email is sent.

**Transitional compatibility (removed in a follow-up ~30 days after cutover,
when the last old Clerk org invitation has expired):** *(Builder-review call,
from the goal "pending invitations keep working through the cutover".)*

- The `organizationMembership.created` webhook branch is kept but reduced to:
  find the PENDING DB `OrgInvitation` for (org, email) and run
  `acceptOrgInvitation` logic for that user; ignore events with no matching DB
  invite (e.g. house coach, which never goes through invites). No other Clerk
  org event is handled.
- Even without the webhook, an old-invite user is caught by the backstop: their
  copied DB invite is PENDING for their verified email, so `/onboarding`,
  `/onboarding/client`, the platform layout and `getCurrentUser` send them to
  `/invite/accept?id=…`.
- Marked in code with `// TRANSITIONAL(clerk-org-invites): remove after <date>`.

Rollout order:

1. **Owner pre-check in the Clerk dashboard (prod and dev):** Organizations
   settings must **allow personal accounts** (not "membership required"),
   otherwise new users without a Clerk org are forced into Clerk's
   create-organization screen. If it's set to required, the owner switches it
   before deploy. This is a dashboard change only the owner makes; the cutover
   does not ship until it's confirmed.
2. `prisma db push` (new model/enum only; additive).
3. Run the migration script dry-run → review → `--apply` (**before** deploy,
   so copied invites exist when the new code goes live).
4. Deploy code. From this point nothing creates Clerk orgs, memberships or org
   invitations.
5. Re-run the script with `--apply` right after deploy to catch anything that
   happened between steps 3 and 4 (idempotent).
6. Watch for a week (backstop route, invite acceptance errors).
7. After ~30 days: remove the transitional webhook branch; optionally delete
   Clerk orgs (removes the $1/org billing) with a separate dry-run-first script,
   then the owner may turn off Clerk Organizations entirely. Deleting a Clerk
   org does not touch Clerk users. Not part of this build.

Local dev uses the same steps against the dev Clerk instance and local DB.

## Testing

- Unit (vitest, existing patterns with mocked prisma/clerk):
  `org-invitation.service` (create, re-invite revokes old, already-member /
  other-account refusals, Clerk failure falls back to plain link, revoke,
  expiry), `acceptOrgInvitation` (email mismatch rejected, unverified email
  rejected, idempotent, re-homing refused, club trial + pending assignments
  called), `attachUserToOrg`, `newOrgId`, migration script logic (pure parts,
  as `live-keys-migration.ts` is tested today), `client-limit` still counts DB
  pending invites.
- Update existing tests that mock `clerkClient().organizations.*` or the
  membership webhook.
- `tsc`, `eslint`, full vitest, `next build`.
- Browser pass (Claude-in-Chrome, local): trainer invites new client → email
  link → one-click sign-up → client onboarding → appears in trainer's clients;
  invite to existing account (sign-in path); wrong-account acceptance refused;
  revoke + resend; bulk invite; admin invitations dialog; club join via
  `/join/<slug>`; new trainer onboarding creates org; admin creates club;
  trainer org with >20 clients (seed) works.

## Builder's latitude

- File/module names above are suggestions; follow existing service/action
  layout and test conventions.
- Email template copy and styling: match existing templates in
  `lib/email/templates`.
- Exact shape of the invite status pages: reuse `AuthShell` + branding like
  `/join/[slug]`.

## Owner actions (not code)

- Confirm/switch Clerk Organizations to allow personal accounts (prod + dev)
  before deploy.
- Run the migration script per §7 and review its mismatch report.
- After ~30 days: approve removing the transitional handler and deleting Clerk
  orgs.
