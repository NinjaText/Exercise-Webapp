# DB Org Memberships (Clerk = auth only) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove every use of Clerk Organizations so org membership, roles and invitations live only in MongoDB, eliminating Clerk's 20-member cap without touching any user account.

**Architecture:** Membership stays `User.clerkOrgId` + `User.role` (one org per user). A new `OrgInvitation` model + service owns invites, sent via Resend; new invitees also get a silent Clerk *application* invitation ticket (one-click verified sign-up). Acceptance happens at `/invite/[token]` (or `/invite/accept?id=` backstop) through one `attachUserToOrg` helper. A transitional `organizationMembership.created` handler keeps old Clerk org invite links working for ~30 days.

**Tech Stack:** Next.js App Router (server actions, RSC), Prisma (MongoDB), Clerk `@clerk/nextjs` v7 (`clerkClient().invitations`), Resend via `lib/email/send.ts`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-db-org-memberships-design.md` (read it first; this plan argues from it).

## Global Constraints

- Commit at the end of each task on branch `db-org-memberships` (owner chose real per-task commits, 2026-12-24). Never push. Message style: `feat(orgs): …` / `test(orgs): …`.
- After the final task, app code (excluding `lib/db/scripts/*` and the TRANSITIONAL webhook branch) has zero matches for: `organizations\.`, `orgRole`, `setActive`, `useOrganizationList`, `maxAllowedMemberships`, `getOrganizationMembershipList`, and no `orgId` destructured from `auth()`.
- New org ids: `org_` + 27 chars crypto-random base62.
- Invitation expiry: **30 days**. Token: 32 random bytes, base64url in the link; DB stores `sha256(token)` hex only.
- At most one `PENDING` invite per (clerkOrgId, email). Emails stored trimmed + lower-cased.
- Only `role = CLIENT` invites are created or accepted.
- Linking rule everywhere is `canAssignPurchaseTo` (`lib/services/org-assignment.ts`): only an org-less CLIENT or a CLIENT already in that org may be linked.
- Accepting requires the invite email to be one of the Clerk user's **verified** email addresses (case-insensitive).
- A Clerk API failure while creating the silent ticket never fails the invite (fall back to the plain `/invite/<token>` link).
- Email send failures never fail the action (`sendEmail` already never throws); the action result reports `emailSent: boolean`.
- Transitional code marked `// TRANSITIONAL(clerk-org-invites): remove after 2027-01-31`.
- Follow existing style: services in `lib/services/*.service.ts`, tests in sibling `__tests__/`, vitest with `vi.hoisted` + `vi.mock("@/lib/prisma")` / `vi.mock("@clerk/nextjs/server")` as in `lib/services/__tests__/club-member.service.test.ts`.

## Review Focus

1. **Invite to an email that already has a Clerk account but no DB row** (e.g. abandoned sign-up) → no Clerk ticket (Clerk rejects/ignores), email links to `/invite/<token>`, sign-in path works and acceptance succeeds. Test in Task 3.
2. **Invitee signed in as a different account clicks the link** → acceptance refused with "sent to x, signed in as y", nothing written. Test in Task 5.
3. **Re-invite/resend the same email** → old token stops working (REVOKED), new one works, pending count for client-limit stays 1. Test in Task 3.
4. **Old Clerk org invite clicked after deploy** (user signs up through Clerk ticket, lands on `/onboarding/client` with no DB row) → backstop finds copied PENDING invite and routes to `/invite/accept`; trainer onboarding is never offered. Tests in Tasks 5 and 6.
5. **Expired or already-accepted token revisited** → accepted-by-same-user redirects to dashboard/onboarding; anyone else / expired sees a status page, no write. Test in Task 5.

---

### Task 1: Schema, org id helper, audit action

**Files:**
- Modify: `prisma/schema.prisma` (add enum + model after `Organization`)
- Create: `lib/orgs/org-id.ts`
- Modify: `lib/audit/catalog.ts` (add `USER_INVITE_ACCEPTED`), and wherever `AUDIT_ACTIONS` is derived/listed in `lib/services/audit-log.service.ts` if it enumerates USERS actions (see line ~244)
- Test: `lib/orgs/__tests__/org-id.test.ts`

**Interfaces:**
- Produces: `newOrgId(): string`; Prisma `OrgInvitation`, enum `OrgInvitationStatus { PENDING ACCEPTED REVOKED EXPIRED }` exactly as spec §3; `AUDIT_ACTIONS.USER_INVITE_ACCEPTED` (label "Accepted invitation", category "USERS", tone "success").

- [ ] **Step 1: Failing test** `org-id.test.ts`:
  - `it("matches org_ + 27 base62")` → `expect(newOrgId()).toMatch(/^org_[0-9A-Za-z]{27}$/)`
  - `it("is unique across 1000 calls")` → `new Set(Array.from({length:1000}, newOrgId)).size === 1000`
- [ ] **Step 2:** `npx vitest run lib/orgs/__tests__/org-id.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement with `crypto.randomBytes` + rejection sampling into a base62 alphabet (no modulo bias).
- [ ] **Step 4:** Add the Prisma enum/model (spec §3 verbatim, plus `@@index([clerkOrgId, status])`, `@@index([email, status])`, `tokenHash @unique`). Run `npx prisma generate` → succeeds. Do **not** run `db push` against prod; local dev DB push (`npx prisma db push`) is fine.
- [ ] **Step 5:** Add the audit action; run `npx vitest run lib/orgs lib/audit lib/services/__tests__/audit-log.service.test.ts` → PASS. `npx tsc --noEmit` → no new errors.
- [ ] **Step 6:** Commit.

### Task 2: `attachUserToOrg`

**Files:**
- Create: `lib/orgs/membership.ts`
- Test: `lib/orgs/__tests__/membership.test.ts`

**Interfaces:**
- Consumes: `canAssignPurchaseTo` (`lib/services/org-assignment.ts`), `consentFieldsFromClerkUser` (`lib/legal/consent.ts`).
- Produces:
  ```ts
  type AttachProfile = { firstName?: string; lastName?: string; phone?: string };
  type AttachResult = { ok: true; user: User; created: boolean } | { ok: false; reason: "other_account" | "no_email" };
  attachUserToOrg(args: {
    clerkUser: { id: string; firstName: string | null; lastName: string | null; imageUrl: string;
                 primaryEmailAddressId: string | null; emailAddresses: { id: string; emailAddress: string }[];
                 unsafeMetadata?: unknown; createdAt: number };
    orgId: string;
    profile?: AttachProfile;
    onboarded?: boolean; // default false; true for program purchase
  }): Promise<AttachResult>
  ```
  Upsert by `clerkId`. Create path writes role `CLIENT`, `clerkOrgId`, names from `profile` → Clerk → `""`, phone from profile, imageUrl, primary email, consent fields. Update path sets only `clerkOrgId`, `imageUrl`, `email` (and `onboarded: true` if requested). Existing row failing `canAssignPurchaseTo` → `{ok:false, reason:"other_account"}` with no write.

- [ ] **Step 1: Failing tests:**
  - `creates a CLIENT row with invite profile taking precedence over Clerk names`
  - `links an org-less CLIENT without changing role or names`
  - `refuses a TRAINER` → `{ok:false, reason:"other_account"}`, `upsert` not called
  - `refuses a CLIENT of another org` (same)
  - `returns created:false for an existing member of the same org`
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 3: Invitation service + email template

**Files:**
- Create: `lib/services/org-invitation.service.ts`
- Create: `lib/email/templates/org-invitation.tsx`
- Modify: `lib/services/invitation.service.ts` — `getOrgInvitations` reads DB (keeps `OrgInvitation` shape: `id`, `email`, `status` lower-case, `createdAt`/`expiresAt` epoch ms; computed `"expired"` for PENDING past expiry; sorted newest first)
- Test: `lib/services/__tests__/org-invitation.service.test.ts`, `lib/services/__tests__/invitation.service.test.ts` (new or updated), `lib/email/templates/__tests__/org-invitation.test.tsx`

**Interfaces:**
- Consumes: `getEmailBranding`, `templateBrand` (`lib/email/branding.ts`), `sendEmail` (`lib/email/send.ts`), `prisma.orgInvitation`.
- Produces:
  ```ts
  hashInviteToken(token: string): string            // sha256 hex
  type InviteError = "already_member" | "other_account" | "invalid_email";
  createOrgInvitation(args: {
    orgId: string; email: string; invitedBy: { id: string; firstName: string; lastName: string } | null;
    profile?: { firstName?: string; lastName?: string; phone?: string };
    sendEmail?: boolean; // default true; migration passes false
  }): Promise<{ ok: true; invitation: OrgInvitation; emailSent: boolean } | { ok: false; error: InviteError; message: string }>
  revokeOrgInvitation(args: { orgId: string; invitationId: string }): Promise<{ ok: boolean }>
  inviteLinkFor(token: string): string               // `${NEXT_PUBLIC_APP_URL}/invite/${token}`
  ```
  `createOrgInvitation` steps per spec §4: normalize → refuse existing member / other account (look up `User` by email) → revoke prior PENDING (org,email) incl. best-effort `clerkClient().invitations.revokeInvitation(clerkInvitationId)` → token → if `clerkClient().users.getUserList({ emailAddress: [email] })` is empty, `invitations.createInvitation({ emailAddress, notify: false, ignoreExisting: true, redirectUrl: inviteLink, expiresInDays: 30, publicMetadata: { orgInvitationId } })` (create DB row first, then update `clerkInvitationId`), button href = returned `url ?? inviteLink`; else / on throw href = `inviteLink` → render `OrgInvitationEmail` and `sendEmail({ to, subject: \`You're invited to join ${orgName}\`, react, fromName: branding.fromName, replyTo: branding.replyTo })` (match how other client mail passes branding fields — check `EmailBranding`).
  Template props: `{ orgName: string; inviterName: string | null; inviteeFirstName: string | null; acceptUrl: string; expiresInDays: number; brand?: EmailBrandProps }`, built on `EmailLayout` like `share-program.tsx`; CTA label "Accept invitation".

- [ ] **Step 1: Failing tests** (mock prisma, clerk, `sendEmail`):
  - `stores sha256 of the token, never the raw token` (the `href` passed to the email contains a token whose hash equals the stored `tokenHash`)
  - `new email: creates a silent Clerk invitation and links its url` (assert `notify:false`, `redirectUrl` ends with `/invite/<token>`)
  - `existing Clerk user: no Clerk invitation, links /invite/<token>`
  - `Clerk createInvitation throws: still ok, links /invite/<token>`
  - `re-invite revokes the previous PENDING row and its Clerk ticket` (Review Focus 3)
  - `already in this org → already_member`; `trainer / other org's client → other_account`; `"not-an-email" → invalid_email`
  - `sendEmail false → ok with emailSent:false`
  - `sendEmail:false option sends nothing`
  - `revokeOrgInvitation only revokes PENDING rows of that org`
  - invitation.service: `maps DB rows to the existing OrgInvitation shape and marks past-expiry PENDING as expired`
  - template: renders org name, inviter, and the accept href
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run these + `lib/billing` tests → PASS (`client-limit` still counts `status === "pending"`). **Step 5:** Commit.

### Task 4: Rewire invite actions

**Files:**
- Modify: `actions/invite-client-action.ts`, `actions/bulk-invite-action.ts`, `actions/invitation-actions.ts`
- Modify UI only if result shape changes: `components/shared/invitations-table.tsx` (revoke takes `invitationId`; resend unchanged)
- Test: update existing tests under `actions/__tests__/` that mock `organizations.createOrganizationInvitation` / `revokeOrganizationInvitation`

**Interfaces:**
- Consumes: Task 3 `createOrgInvitation`, `revokeOrgInvitation`, `getOrgInvitations`.
- Produces: unchanged exported action signatures and result shapes (`inviteClientAction` still returns `{ success, data: { email } }` / `client_limit` code; `bulkInviteAction` still returns `InviteEmailResult[]`). `InviteClientMetadata` type stays exported (webhook transitional code still reads it) but is no longer sent to Clerk.

- [ ] **Step 1:** Update tests to expect `createOrgInvitation` calls (with `profile` from the dialog fields, `invitedBy` = caller) and audit `USER_INVITED`; `revokeInvitationAction` → `revokeOrgInvitation` + audit `USER_INVITE_REVOKED`; `resendInvitationAction(email)` → `createOrgInvitation` (which revokes the old one). Error mapping: `InviteError` `message` surfaces as `error`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; remove `clerkErrorMessage` usages that no longer apply. **Step 4:** `npx vitest run actions` → PASS. **Step 5:** Commit.

### Task 5: Acceptance flow + backstop lookup

**Files:**
- Modify: `lib/services/org-invitation.service.ts` (add functions below)
- Create: `app/invite/[token]/page.tsx`, `app/invite/accept/page.tsx`, shared status UI `app/invite/invite-status.tsx`
- Modify: `lib/auth/public-routes.ts` (add `"/invite/(.*)"` with a comment), `lib/auth/__tests__/public-routes.test.ts`
- Test: `lib/services/__tests__/org-invitation.accept.test.ts`

**Interfaces:**
- Consumes: Task 2 `attachUserToOrg`; `ensureMemberSubscription` + `getOrgCapabilities(org).billing === "member"`; `applyPendingAssignmentsForNewClient(trainerId, email, userId)` with trainer = first `TRAINER` in org (as the webhook does today); `logAudit` `USER_INVITE_ACCEPTED`.
- Produces:
  ```ts
  type InviteLookup =
    | { state: "valid"; invitation: OrgInvitation }
    | { state: "invalid" | "revoked" | "expired" }
    | { state: "accepted"; invitation: OrgInvitation };
  findInvitationByToken(token: string): Promise<InviteLookup>
  findPendingInvitationForEmails(emails: string[]): Promise<OrgInvitation | null> // newest valid PENDING, non-expired
  verifiedEmailsOf(clerkUser): string[]  // lower-cased, verification.status === "verified"
  type AcceptResult =
    | { ok: true; userId: string; onboarded: boolean }
    | { ok: false; reason: "email_mismatch" | "other_account" | "not_pending" | "expired" };
  acceptOrgInvitation(args: { invitationId: string; clerkUserId: string }): Promise<AcceptResult>
  ```
  `acceptOrgInvitation`: load invite; ACCEPTED by this same user → `ok:true` (idempotent); not PENDING → `not_pending`; expired → `expired` (write `EXPIRED`); fetch Clerk user; invite email ∉ verified emails → `email_mismatch`; `attachUserToOrg` with invite profile; on `other_account` return it; then club trial / pending assignments (best-effort, try/catch + console.error, as webhook today); mark ACCEPTED with `updateMany({ where: { id, status: "PENDING" } })` (race-safe); audit.
- Pages:
  - `/invite/[token]`: `findInvitationByToken`. Non-valid states → `InviteStatus` (org-branded `AuthShell`, headline per state; `accepted` by current user → redirect). Signed out + valid → `ConsentedSignUp` with `routing="hash"`, `forceRedirectUrl=/invite/<token>`, plus "Already have an account? Sign in" link `/sign-in?redirect_url=/invite/<token>`, org branding via `getOrgBranding(invite.clerkOrgId)`. Signed in → `acceptOrgInvitation`; `email_mismatch` → status page naming both emails with a sign-out button (`SignOutButton` redirect back to the invite); success → `/onboarding/client` if not onboarded else `/dashboard`.
  - `/invite/accept?id=`: signed-out → `/sign-in?redirect_url=…`; signed in → same accept + redirects (no token needed; verified email is the proof).

- [ ] **Step 1: Failing tests:**
  - `accepts for a verified matching email: attaches, marks ACCEPTED, audits`
  - `email_mismatch when invite email is not among verified emails` — includes the case where the email exists on the Clerk user but is **unverified** (Review Focus 2)
  - `idempotent: second accept by the same user returns ok without re-attaching`
  - `not_pending for REVOKED; expired writes EXPIRED` (Review Focus 5)
  - `other_account passes through and leaves invite PENDING`
  - `club org → ensureMemberSubscription; trainer org → applyPendingAssignmentsForNewClient; failures there still return ok`
  - `findInvitationByToken maps unknown hash → invalid`
  - `findPendingInvitationForEmails ignores expired and picks newest`
  - public-routes test: `/invite/abc` and `/invite/accept` are public
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement service + pages. **Step 4:** Run → PASS; `npx tsc --noEmit` clean. **Step 5:** Commit.

### Task 6: Remove session-org reads; pending-invite backstop

**Files:**
- Modify: `lib/current-user.ts`, `app/(platform)/layout.tsx`, `app/onboarding/page.tsx`, `app/onboarding/client/page.tsx`, `lib/branding/client-onboarding.ts` (+ its test), `actions/onboarding-actions.ts` (`completeTrainerOnboarding` guard; `completeClientOnboarding`), `app/(platform)/programs/upload/page.tsx`, `programs/new/page.tsx`, `programs/[id]/edit/page.tsx`, `clients/[id]/page.tsx`, `exercises/page.tsx`, `exercises/[id]/page.tsx`, `exercises/[id]/edit/page.tsx`, `analytics/page.tsx`, `actions/program-actions.ts:1044`; grep for any other `orgId` destructured from `auth()`.
- Create: `lib/orgs/pending-invite-redirect.ts`
- Test: `lib/orgs/__tests__/pending-invite-redirect.test.ts`; update `actions/__tests__` onboarding tests and `lib/branding/__tests__/client-onboarding*.test.ts`

**Interfaces:**
- Consumes: Task 5 `findPendingInvitationForEmails`, `verifiedEmailsOf`.
- Produces: `pendingInviteRedirect(clerkUserId: string): Promise<string | null>` → `"/invite/accept?id=<id>"` or null (uses `currentUser()`; never throws — on error returns null). `resolveClientOnboardingOrgId(dbUser, pendingInviteOrgId: string | null)`.

Behaviour (spec §5–6):
- Row-less signed-in user: `getCurrentUser`, platform layout, `/onboarding`, `/onboarding/client` call `pendingInviteRedirect` first; if non-null redirect there; otherwise existing behaviour (`/onboarding`).
- `completeTrainerOnboarding`: replace `!existing && sessionOrgId && orgRole !== "org:admin"` with `!existing && (await pendingInviteRedirect(userId))` → "This account is a client account." Remove `sessionOrgId` reuse.
- `completeClientOnboarding`: if no DB row (or row with null org) and `pendingInviteRedirect` is non-null → return `{ success:false, error:"Please accept your invitation first.", redirectTo }`; client form follows `redirectTo` if present (check `components/onboarding/client-onboarding-form.tsx`). Drop `orgId` writes — keep stored `clerkOrgId`.
- `current-user.ts`: delete the `orgId && !user.clerkOrgId` auto-sync block.
- Program/exercise/analytics/client pages: `user.clerkOrgId ?? undefined` (drop `sessionOrgId`).

- [ ] **Step 1: Failing tests:** `pendingInviteRedirect returns accept url for a verified email with a PENDING invite`; `returns null when none / on Clerk error`; onboarding action: `trainer onboarding refused when a pending invite exists` (Review Focus 4); `client onboarding without row but with pending invite returns redirectTo`; client-onboarding branding helper uses pending invite org.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement all file edits. **Step 4:** `npx vitest run` (whole suite) → PASS; `grep -rnE "orgId(: \w+)?[,}].*= await auth\(\)|orgRole" app actions lib components --include=*.ts --include=*.tsx | grep -v __tests__` → no matches. **Step 5:** Commit.

### Task 7: Stop creating/removing Clerk orgs and memberships

**Files:**
- Modify: `actions/onboarding-actions.ts` (org create → `newOrgId()` + DB row), `lib/services/club.service.ts` (create with `newOrgId()`, drop `deleteClerkOrg` + Clerk rename at ~362; keep house-coach Clerk *user* cleanup on rollback), `lib/services/club-member.service.ts` (`enrollClubMember` → `attachUserToOrg`, keep `EnrollResult`), `lib/services/house-coach.service.ts` (drop `createOrganizationMembership`), `lib/services/program-purchase.service.ts` (drop membership block; DB upsert unchanged), `lib/services/club-ownership.service.ts` (`removeOrgTrainer`: drop Clerk call; DB update + deactivate stays; simplify error message), `actions/organization-actions.ts` (drop Clerk rename), `lib/services/organization.service.ts` (`getOrganization`: keep Clerk lazy-backfill **only** behind `// TRANSITIONAL(clerk-org-invites)`; otherwise unchanged), `lib/services/admin.service.ts` (`listClerkOrganizations` → `listOrganizations(): Promise<{id: string; name: string}[]>` from DB, `id` = `clerkOrgId`, sorted by name) + `app/admin/global-programs/page.tsx`, `new/page.tsx`, `generate/page.tsx`
- Delete: `app/join/[slug]/complete/activate-org.tsx` and its usage in `page.tsx` (redirect directly to `next`), `lib/clerk-org-limits.ts` (inline `20` into `lib/db/scripts/migrate-to-live-keys.ts` as a local const with a comment)
- Test: update `club-member`, `house-coach`, `club`, `club-ownership`, `program-purchase`, `admin.service`, `organization.service`, onboarding action tests to assert **no** `organizations.*` calls and the DB writes.

**Interfaces:**
- Consumes: Task 1 `newOrgId`, Task 2 `attachUserToOrg`.
- Produces: `listOrganizations()` replacing `listClerkOrganizations` (same element shape).

- [ ] **Step 1:** Update the tests listed (remove Clerk-org expectations; add `expect(clerk.organizations?.createOrganization).not.toHaveBeenCalled()` style assertions; new-org id matches `/^org_/`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** `npx vitest run` → PASS; `grep -rnE "organizations\.|maxAllowedMemberships|useOrganizationList|setActive\(" app actions lib components --include=*.ts --include=*.tsx | grep -vE "__tests__|lib/db/scripts|TRANSITIONAL"` → only the TRANSITIONAL `getOrganization` fallback. **Step 5:** Commit.

### Task 8: Clerk webhook reduction + transitional handler

**Files:**
- Modify: `app/api/webhooks/clerk/route.ts`
- Test: `app/api/webhooks/clerk/__tests__/*` (update or create `route.test.ts` following existing webhook test style if present)

**Interfaces:**
- Consumes: Task 5 `acceptOrgInvitation`, `prisma.orgInvitation`.

Behaviour: delete `resolveInviteMetadata`, `organizationMembership.deleted`, `organization.updated` branches. Replace `organizationMembership.created` with TRANSITIONAL: skip house coaches (existing `isHouseCoachClerkUser`); fetch Clerk user; find PENDING `OrgInvitation` where `clerkOrgId = organization.id` and `email ∈` user's emails; if found → `acceptOrgInvitation({ invitationId, clerkUserId })` (log non-ok reasons); if none → log and return 200. Keep `user.updated`, `user.deleted`, `session.*` untouched.

- [ ] **Step 1: Failing tests:** `membership.created with a matching copied invite accepts it`; `without a matching invite does nothing`; `house coach ignored`; `organization.updated no longer writes`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit.

### Task 9: Migration script

**Files:**
- Create: `lib/db/scripts/org-memberships-migration.ts` (pure planning logic), `lib/db/scripts/migrate-org-memberships-to-db.ts` (CLI: loads env like `migrate-to-live-keys.ts`, fetches Clerk data with full pagination, calls the planner, applies with `--apply`, prints report)
- Modify: `package.json` script `"db:migrate-org-memberships": "npx tsx lib/db/scripts/migrate-org-memberships-to-db.ts"`
- Test: `lib/db/scripts/__tests__/org-memberships-migration.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type ClerkOrgSnap = { id: string; name: string };
  type ClerkMemberSnap = { orgId: string; clerkUserId: string; primaryEmail: string | null; houseCoach: boolean };
  type ClerkInviteSnap = { orgId: string; email: string; expiresAt: number; publicMetadata: Record<string, unknown> };
  type DbUserSnap = { id: string; clerkId: string; clerkOrgId: string | null };
  type MigrationPlan = {
    createOrgs: ClerkOrgSnap[];
    fillUserOrg: { userId: string; orgId: string }[];
    syntheticInvites: { orgId: string; email: string }[];   // member with no DB row
    copyInvites: { orgId: string; email: string; expiresAt: Date; profile: { firstName?: string; lastName?: string; phone?: string } }[];
    mismatches: { userId: string; dbOrgId: string; clerkOrgId: string }[];
    skipped: { reason: string; detail: string }[];
  };
  planOrgMembershipMigration(input: {
    clerkOrgs: ClerkOrgSnap[]; members: ClerkMemberSnap[]; invites: ClerkInviteSnap[];
    dbOrgIds: Set<string>; dbUsers: DbUserSnap[]; existingPendingInvites: { orgId: string; email: string }[];
  }): MigrationPlan
  ```
  Rules (spec §7): house-coach members skipped; invites/synthetic invites already PENDING in DB for (org,email) skipped (idempotency); member with no email → `skipped`; profile from `invitedFirstName/LastName/Phone` metadata. Apply uses `prisma.orgInvitation.create` directly with a random token hash (no email, no Clerk ticket) for both `copyInvites` (keeping `expiresAt`) and `syntheticInvites` (30 days). Never revokes Clerk invitations.

- [ ] **Step 1: Failing tests:** one per rule above, plus `running the plan twice against its own output yields an empty plan`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement planner + CLI (dry-run default, prints counts and full mismatch list). **Step 4:** PASS. Run dry-run against **local** dev DB + dev Clerk: `npm run db:migrate-org-memberships` → prints a report without writing. **Step 5:** Commit.

### Task 10: Whole-branch verification

- [ ] **Step 1:** `npx tsc --noEmit` → no errors. `npm run lint` → no new errors. `npx vitest run` → all pass. `npm run build` → succeeds.
- [ ] **Step 2:** Global-constraint greps (from Global Constraints) → only TRANSITIONAL hits.
- [ ] **Step 3:** Local `npx prisma db push`, then `npm run db:migrate-org-memberships -- --apply` on local DB.
- [ ] **Step 4:** Claude-in-Chrome pass (local dev, per browser-testing prefs): trainer invites new email → open email link (use `EMAIL_REDIRECT_TO` / Resend logs) → one-click sign-up → client onboarding → client appears for trainer; invite existing account → sign-in path → accepted; wrong account → refused page; revoke then old link → status page; resend → only new link works; bulk invite; admin invitations dialog; club join `/join/<slug>`; new trainer onboarding (new `org_` id, no Clerk org created — confirm in Clerk dashboard list count unchanged); admin create club; seed a trainer org with 25 clients and confirm clients list/invite works.
- [ ] **Step 5:** Write handoff `docs/superpowers/plans/2026-12-24-db-org-memberships-handoff.md`: owner actions (Clerk personal-accounts setting prod+dev, prod `db push`, migration dry-run → apply before deploy → re-run after deploy, transitional removal on/after 2027-01-31, optional Clerk org deletion). Commit.
