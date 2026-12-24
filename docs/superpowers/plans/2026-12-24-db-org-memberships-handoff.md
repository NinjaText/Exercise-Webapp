# DB Org Memberships — Rollout Runbook (owner)

Branch: `db-org-memberships`. Spec: `docs/superpowers/specs/2026-12-24-db-org-memberships-design.md` §7.

After this ships, Clerk is used only for sign-in. Orgs, memberships and invitations live in MongoDB, so Clerk's 20-member org cap no longer applies. No user account changes and nobody re-registers.

## Before deploy

1. **Clerk dashboard (prod and dev), Organizations settings.** Make sure **personal accounts are allowed**, not "membership required". If membership is required, every new user without a Clerk org is forced onto Clerk's create-organization screen.
2. **Schema:** `npx prisma db push` against prod. This change only adds things: the `OrgInvitation` model and the `OrgInvitationStatus` enum.
3. **Migration dry run** with the prod env loaded (live Clerk key + prod `DATABASE_URL`):
   ```bash
   npm run db:migrate-org-memberships
   ```
   Review the report:
   - **Orgs to create.** These are Clerk orgs with no DB row. They are created as plain trainer orgs, so if any of them is really a club, stop and fix it by hand.
   - **Users whose org gets filled.** These are DB users with a null org who are members in Clerk. Inactive users are skipped.
   - **Synthetic invites.** These are Clerk members with no DB account. They get a pending invite and no email is sent. On their next sign-in they are routed to "Join <org>".
   - **Copied invites.** These are pending Clerk org invitations. They are copied into the DB, left alive in Clerk, and no email is sent.
   - **Mismatches.** These users are in Clerk org X but the DB says Y. They are only reported. The DB value is what the app already uses, so nothing changes for them.
4. **Apply:** `npm run db:migrate-org-memberships -- --apply`. Writes are not in a transaction. If the run fails partway, re-run it; it converges.

## Deploy

5. Deploy the branch.
6. **Immediately re-run** `npm run db:migrate-org-memberships -- --apply`. This catches invitations the old code created between steps 4 and 5. Until it runs, someone accepting one of those through Clerk would land on the trainer sign-up form.

## Verify (prod)

- A trainer invites a new email. The invitee receives an email branded for the org and creates an account in one click. They then see "Join <org>" → **Accept invitation** → client onboarding, and they appear in the trainer's client list.
- Inviting an email that already has an account → the invitee is shown the sign-in form first, then returns to the invite.
- Revoke an invite → its link shows "no longer valid". Resend → only the newest link works.
- Club join via `/join/<slug>` works. For card-required clubs it continues to Stripe checkout exactly once.
- A new trainer signs up → the org is created in the DB only. The number of orgs in the Clerk dashboard stays the same.

## After about 30 days (on or after 2027-01-31)

- Remove the code marked `TRANSITIONAL(clerk-org-invites)`:
  - The `organizationMembership.created` branch in `app/api/webhooks/clerk/route.ts`.
  - The Clerk lazy-backfill in `lib/services/organization.service.ts` `getOrganization`.
- Optional: delete the old Clerk orgs. This stops the $1/org billing. Do a dry run first. Deleting a Clerk org does not touch Clerk users.
- Optional: turn off Clerk Organizations entirely.

## Migration caveats

- Run the migration exactly twice: once before deploy and once right after. Do not schedule it or re-run it later. After deploy, removing a client or trainer only changes the DB; their old Clerk membership still exists. A later re-run would therefore put a removed user's org back on them. The step-6 re-run happens straight after deploy, so it can't be affected.
- Changes made in Clerk by the old code between the two runs are not reconciled. For example, a Clerk invite revoked in that window leaves a pending DB copy that takes up a seat until the trainer revokes it.
- If a brand-new sign-up uses an email that already belongs to another stale DB user, joining or accepting fails with an error. This was already true before this change.

## Known behaviours to be aware of

- An invited person who has no account yet is routed to the invite on every sign-in until they accept or the invite expires (30 days). They cannot use trainer sign-up with that email in that period.
- If sending the invite email fails, the invite still exists and **Resend** works. The UI does not yet flag the failure.
