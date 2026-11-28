import { NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/auth/cron-secret";
import { sweepReferrals } from "@/lib/referrals/sweep";

// Stripe calls per open referral; allow a long run.
export const maxDuration = 300;

/**
 * GET /api/cron/referral-retention
 *
 * Daily referral upkeep: backfills missed payments from Stripe, marks churn,
 * verifies retention with Stripe and awards retention bonuses.
 *
 * Called by Vercel Cron (see vercel.json). Secured with the shared
 * CRON_SECRET convention: Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(request: Request) {
  // Fails closed when CRON_SECRET is unset (lib/auth/cron-secret.ts).
  const unauthorized = requireCronSecret(request);
  if (unauthorized) return unauthorized;

  try {
    return NextResponse.json(await sweepReferrals());
  } catch (error) {
    console.error("referral-retention cron job failed:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
