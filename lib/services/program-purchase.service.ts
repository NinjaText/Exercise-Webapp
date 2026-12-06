import { cache } from "react";
import { clerkClient } from "@clerk/nextjs/server";
import type { ProgramPurchase } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { duplicateProgram, assignProgram } from "@/lib/services/program.service";
import { sendProgramWelcomeEmail } from "@/lib/email/send-program-welcome";
import { canAssignPurchaseTo } from "@/lib/services/org-assignment";

export interface FulfillSessionInput {
  id: string;
  email: string | null;
  amountTotal: number | null;
  currency: string | null;
  packageIds: string[];
}

/**
 * `React.cache()`-wrapped so the sales success page's `generateMetadata`
 * (which only needs `orgId` for branding) and its page body (which needs the
 * full row for claim/pending status) share one DB read per request instead
 * of two.
 */
export const getPurchaseBySessionId = cache(
  async (sessionId: string): Promise<ProgramPurchase | null> => {
    return prisma.programPurchase.findUnique({
      where: { stripeCheckoutSessionId: sessionId },
    });
  }
);

/**
 * Terminal status for a paid purchase whose buyer email belongs to an account
 * that can't be assigned into the seller's org (a trainer, or another org's
 * client). Never retried; the trainer resolves it by hand.
 */
export const NEEDS_REVIEW_STATUS = "NEEDS_REVIEW";

/**
 * Terminal status for a paid purchase whose fulfillment kept failing until the
 * retry sweep gave up (RETRY_GIVE_UP_AFTER_MS). Never retried again; the
 * success page tells the buyer to contact their coach. To re-queue one by
 * hand, set its status back to "FAILED".
 */
export const FULFILLMENT_FAILED_STATUS = "FULFILLMENT_FAILED";

/**
 * How long after a purchase row was created the retry sweep keeps retrying a
 * failing fulfillment (the cron runs every 5 minutes, so roughly 70 tries).
 * Long enough to ride out a Clerk/DB outage; a permanent failure (template
 * deleted, ...) then stops instead of re-running every 5 minutes forever.
 */
export const RETRY_GIVE_UP_AFTER_MS = 6 * 60 * 60 * 1000;

export { canAssignPurchaseTo };

/**
 * Clerk `privateMetadata` key stamped on a Clerk user that fulfillment itself
 * created, holding the checkout session id. It is the only proof that a
 * purchase made the account (rather than finding an existing one by the
 * unverified email typed at Stripe Checkout), so it alone unlocks the
 * passwordless claim on the success page.
 */
export const PURCHASE_CREATED_ACCOUNT_KEY = "createdByProgramPurchase";

/**
 * How long after fulfillment created the account the success page (and the
 * welcome-email link, which points at it) may still sign the buyer in without
 * a password. After that the buyer signs in normally.
 */
export const CLAIM_TICKET_WINDOW_MS = 30 * 60 * 1000;

/**
 * Whether the success page may mint a Clerk sign-in ticket for this purchase.
 * Only when the buyer's Clerk user was created by THIS purchase, has never set
 * a password, the claim isn't finished, and the window hasn't passed. Any
 * pre-existing account (found in the DB or in Clerk by email) must sign in
 * itself: the checkout email is unverified, so a ticket for it would hand the
 * account to whoever typed that email. Returns the seconds the ticket may
 * live, or 0 when no ticket may be minted.
 */
export function claimTicketSecondsLeft(
  purchase: Pick<ProgramPurchase, "stripeCheckoutSessionId" | "status" | "buyerClerkId" | "accountClaimedAt">,
  clerkUser: { id: string; createdAt: number; passwordEnabled: boolean; privateMetadata?: Record<string, unknown> | null },
  now: number = Date.now()
): number {
  if (purchase.status !== "COMPLETED" || purchase.accountClaimedAt) return 0;
  if (!purchase.buyerClerkId || clerkUser.id !== purchase.buyerClerkId) return 0;
  if (clerkUser.passwordEnabled) return 0;
  if (clerkUser.privateMetadata?.[PURCHASE_CREATED_ACCOUNT_KEY] !== purchase.stripeCheckoutSessionId) return 0;
  const left = clerkUser.createdAt + CLAIM_TICKET_WINDOW_MS - now;
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

export async function fulfillProgramPurchase(
  session: FulfillSessionInput
): Promise<{ clerkUserId: string } | null> {
  // 1. Idempotency
  const existing = await prisma.programPurchase.findUnique({
    where: { stripeCheckoutSessionId: session.id },
  });
  if (existing?.status === "COMPLETED" || existing?.status === NEEDS_REVIEW_STATUS) return null;

  const email = session.email?.trim().toLowerCase();
  if (!email) throw new Error("Checkout session has no buyer email");
  if (session.packageIds.length === 0) throw new Error("No packages in session metadata");

  // 2. Load packages (source of truth for template + trainer + price)
  const packages = await prisma.coachPackage.findMany({
    where: { id: { in: session.packageIds } },
  });
  if (packages.length === 0) throw new Error("Purchased packages not found");
  const trainerId = packages[0].trainerId;

  const trainer = await prisma.user.findUnique({ where: { id: trainerId } });
  if (!trainer?.clerkOrgId) throw new Error("Selling trainer has no organization");
  const orgId = trainer.clerkOrgId;

  // 3. Ensure a pending purchase row exists (created once; reused on retry)
  if (!existing) {
    await prisma.programPurchase.create({
      data: {
        stripeCheckoutSessionId: session.id,
        buyerEmail: email,
        trainerId,
        orgId,
        packageIds: session.packageIds,
        amountInCents: session.amountTotal ?? 0,
        currency: session.currency ?? "usd",
        status: "PENDING",
      },
    });
  }

  // 4. Resolve or create the buyer (Clerk + DB), idempotently
  const clerk = await clerkClient();
  const dbExisting = await prisma.user.findUnique({ where: { email } });
  // True only when the Clerk user was created by this purchase (now, or by an
  // earlier run of this same purchase that failed later on). An account found
  // by email is never "new": it gets no passwordless claim (see
  // claimTicketSecondsLeft) and its welcome email links to plain sign-in.
  let isNewAccount = false;

  // A checkout by email must never re-home an existing account: a trainer, or
  // a client of another org, is not moved into the seller's org. The purchase
  // is parked (terminal, not retried) for the trainer to handle manually and
  // the buyer is told to sign in with their existing account.
  if (dbExisting && !canAssignPurchaseTo(dbExisting, orgId)) {
    await prisma.programPurchase.update({
      where: { stripeCheckoutSessionId: session.id },
      data: { status: NEEDS_REVIEW_STATUS, buyerUserId: dbExisting.id, buyerClerkId: dbExisting.clerkId },
    });
    console.warn(
      `fulfillProgramPurchase: buyer ${dbExisting.id} (${dbExisting.role}, org ${dbExisting.clerkOrgId}) ` +
        `cannot be assigned into org ${orgId}; purchase parked as ${NEEDS_REVIEW_STATUS}`,
      { sessionId: session.id }
    );
    return null;
  }

  let clerkUserId = dbExisting?.clerkId ?? null;
  let clerkFirstName = dbExisting?.firstName ?? undefined;

  if (clerkUserId) {
    // A retry after an earlier run of this purchase created the account and
    // its DB row, then failed: still the purchase's own new account.
    const clerkUser = await clerk.users.getUser(clerkUserId).catch(() => null);
    isNewAccount = clerkUser?.privateMetadata?.[PURCHASE_CREATED_ACCOUNT_KEY] === session.id;
  } else {
    const found = await clerk.users.getUserList({ emailAddress: [email] });
    if (found.data.length > 0) {
      clerkUserId = found.data[0].id;
      clerkFirstName = found.data[0].firstName ?? undefined;
      isNewAccount =
        found.data[0].privateMetadata?.[PURCHASE_CREATED_ACCOUNT_KEY] === session.id;
    } else {
      const created = await clerk.users.createUser({
        emailAddress: [email],
        skipPasswordRequirement: true,
        privateMetadata: { [PURCHASE_CREATED_ACCOUNT_KEY]: session.id },
      });
      clerkUserId = created.id;
      clerkFirstName = created.firstName ?? undefined;
      isNewAccount = true;
    }
  }

  // Ensure org membership. Skip entirely if the buyer is already in this org
  // (avoids an unnecessary Clerk call and its membership-quota consumption).
  // Otherwise ignore "already a member" errors from Clerk; rethrow anything else.
  if (dbExisting?.clerkOrgId !== orgId) {
    try {
      await clerk.organizations.createOrganizationMembership({
        organizationId: orgId,
        userId: clerkUserId,
        role: "org:member",
      });
    } catch (err: unknown) {
      const alreadyMember =
        !!err && typeof err === "object" && "errors" in err &&
        Array.isArray((err as { errors?: unknown }).errors) &&
        (err as { errors: Array<{ code?: string; message?: string }> }).errors.some(
          (e) =>
            (typeof e?.code === "string" && e.code.includes("already_a_member")) ||
            (typeof e?.message === "string" && /already a member/i.test(e.message))
        );
      if (!alreadyMember) throw err;
    }
  }

  // Upsert DB user as an onboarded CLIENT in the trainer's org. An existing
  // row here is a CLIENT of this org or org-less (canAssignPurchaseTo), so
  // setting the org never moves anyone; role and clerkId are left alone.
  const dbUser = await prisma.user.upsert({
    where: { email },
    update: { clerkOrgId: orgId, onboarded: true },
    create: {
      clerkId: clerkUserId,
      email,
      firstName: clerkFirstName ?? "",
      lastName: "",
      role: "CLIENT",
      clerkOrgId: orgId,
      onboarded: true,
    },
  });

  // Minimal profile so the client onboarding wizard is skipped
  await prisma.clientProfile.upsert({
    where: { userId: dbUser.id },
    update: {},
    create: { userId: dbUser.id },
  });

  // 5. Clone each template and assign the copy (idempotent across retries:
  //    reuse a program already cloned+assigned to this buyer from a prior run)
  const startDate = new Date();
  const assignedProgramIds: string[] = [];
  const skippedPackageIds: string[] = [];
  let newAssignments = 0;
  for (const pkg of packages) {
    if (!pkg.programTemplateId) {
      console.warn(
        `fulfillProgramPurchase: package ${pkg.id} has no programTemplateId; skipping`,
        { sessionId: session.id }
      );
      skippedPackageIds.push(pkg.id);
      continue;
    }
    const existingCopy = await prisma.program.findFirst({
      where: { sourceTemplateId: pkg.programTemplateId, clientId: dbUser.id },
      select: { id: true },
    });
    if (existingCopy) {
      assignedProgramIds.push(existingCopy.id);
      continue;
    }
    const copy = await duplicateProgram(pkg.programTemplateId, trainerId, false, { keepName: true });
    await assignProgram(copy.id, dbUser.id, startDate);
    assignedProgramIds.push(copy.id);
    newAssignments += 1;
  }

  // 6. Complete the purchase record
  await prisma.programPurchase.update({
    where: { stripeCheckoutSessionId: session.id },
    data: {
      status: "COMPLETED",
      buyerUserId: dbUser.id,
      buyerClerkId: clerkUserId,
      assignedProgramIds,
    },
  });

  // 7. Welcome email — only when something new happened this run (avoids a
  //    duplicate email on an idempotent retry that assigned nothing new)
  if (newAssignments > 0 || isNewAccount) {
    const programName = packages.map((p) => p.name).join(" + ");
    await sendProgramWelcomeEmail({
      to: email,
      firstName: dbUser.firstName || undefined,
      programName,
      // Only an account this purchase created gets the success-page link (a
      // short-lived passwordless claim). Existing accounts sign in normally.
      loginUrl: isNewAccount
        ? `${process.env.NEXT_PUBLIC_APP_URL}/p/${packages[0].slug}/success?session_id=${session.id}`
        : `${process.env.NEXT_PUBLIC_APP_URL}/sign-in`,
      isNewAccount,
      clerkOrgId: orgId,
    });
  }

  return { clerkUserId };
}

/**
 * Retries any ProgramPurchase left in a non-terminal state (PENDING or
 * FAILED) after fulfillment normally runs in the background (see the
 * `checkout.session.completed` webhook handler, which acks Stripe
 * immediately via `after()` rather than blocking on the ~seconds-long
 * account-creation + program-clone work). A grace period excludes rows still
 * being processed by their original in-flight run.
 *
 * A row that still fails RETRY_GIVE_UP_AFTER_MS after it was created is moved
 * to the terminal FULFILLMENT_FAILED_STATUS and never retried again.
 *
 * Intended to be called by a scheduled cron job. Safe to run repeatedly:
 * fulfillProgramPurchase is idempotent per purchase.
 */
export async function retryStuckProgramPurchases(
  graceMs = 5 * 60 * 1000,
  now: number = Date.now()
): Promise<{ retried: number; succeeded: number; failed: number; gaveUp: number }> {
  const stuck = await prisma.programPurchase.findMany({
    where: {
      status: { in: ["PENDING", "FAILED"] },
      createdAt: { lt: new Date(now - graceMs) },
    },
  });

  let succeeded = 0;
  let failed = 0;
  let gaveUp = 0;
  for (const purchase of stuck) {
    try {
      await fulfillProgramPurchase({
        id: purchase.stripeCheckoutSessionId,
        email: purchase.buyerEmail,
        amountTotal: purchase.amountInCents,
        currency: purchase.currency,
        packageIds: purchase.packageIds,
      });
      succeeded += 1;
    } catch (err) {
      console.error(
        `retryStuckProgramPurchases: retry failed for session ${purchase.stripeCheckoutSessionId}`,
        err
      );
      // Past the retry window the failure is treated as permanent: park the
      // row in a terminal state so the sweep stops re-running it.
      const giveUp = now - purchase.createdAt.getTime() >= RETRY_GIVE_UP_AFTER_MS;
      if (giveUp) {
        console.error(
          `retryStuckProgramPurchases: giving up on session ${purchase.stripeCheckoutSessionId} ` +
            `(purchase ${purchase.id}, trainer ${purchase.trainerId}, buyer ${purchase.buyerEmail}); ` +
            `marked ${FULFILLMENT_FAILED_STATUS}, needs manual follow-up`
        );
      }
      await prisma.programPurchase
        .updateMany({
          where: { id: purchase.id, status: { not: "COMPLETED" } },
          data: { status: giveUp ? FULFILLMENT_FAILED_STATUS : "FAILED" },
        })
        .catch(() => {});
      failed += 1;
      if (giveUp) gaveUp += 1;
    }
  }

  return { retried: stuck.length, succeeded, failed, gaveUp };
}
