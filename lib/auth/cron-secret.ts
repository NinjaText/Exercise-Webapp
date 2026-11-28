import { NextResponse } from "next/server";

/**
 * Shared bearer check for cron routes (Vercel Cron sends
 * `Authorization: Bearer <CRON_SECRET>`). Fails CLOSED: with no CRON_SECRET
 * configured every call is refused, so a deployment that forgot the secret
 * never exposes a public trigger. Returns the response to send, or null when
 * the caller is allowed.
 */
export function requireCronSecret(request: Request): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("[cron] CRON_SECRET is not set; refusing request");
    return NextResponse.json({ error: "Cron is not configured" }, { status: 503 });
  }
  const authHeader = request.headers.get("Authorization");
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
