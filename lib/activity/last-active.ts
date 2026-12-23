import { after } from "next/server";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { LAST_ACTIVE_THROTTLE_MS, NEW_VISIT_GAP_MS } from "@/lib/activity/constants";
import { nullOrUnset } from "@/lib/db/mongo-null";
import { AUDIT_ACTIONS, logUserAudit } from "@/lib/services/audit-log.service";

/**
 * "Last active" tracking.
 *
 * Every authenticated page render, server action and client heartbeat calls
 * `touchLastActive` with the user row it already loaded. The write only
 * happens when the stored value is older than THROTTLE_MS, so an active user
 * costs at most one small update every few minutes and the hot path does no
 * extra reads.
 *
 * Activity after a gap of NEW_VISIT_GAP_MS (or the first activity ever) is
 * also a new visit, written to the audit log as APP_OPENED. Clerk keeps users
 * signed in for days, so the LOGIN entry alone misses most visits.
 */
type ActivityUser = { id: string; lastActiveAt?: Date | null };

export function isLastActiveStale(lastActiveAt: Date | null | undefined, now = Date.now()): boolean {
  return !lastActiveAt || now - new Date(lastActiveAt).getTime() >= LAST_ACTIVE_THROTTLE_MS;
}

export function isNewVisit(lastActiveAt: Date | null | undefined, now = Date.now()): boolean {
  return !lastActiveAt || now - new Date(lastActiveAt).getTime() >= NEW_VISIT_GAP_MS;
}

/** A coarse device label from the user-agent; the raw string is never stored. */
export function deviceFromUserAgent(ua: string | null | undefined): "Phone" | "Tablet" | "Computer" | undefined {
  if (!ua) return undefined;
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return "Tablet";
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return "Phone";
  return "Computer";
}

async function writeLastActive(userId: string, at: Date): Promise<void> {
  try {
    await prisma.user.update({ where: { id: userId }, data: { lastActiveAt: at } });
  } catch (err) {
    // Tracking must never break the request it rides on.
    console.error("[last-active] failed to record activity", err);
  }
}

/**
 * Records a visit: the conditional update only matches while lastActiveAt is
 * still outside the gap, so concurrent requests (layout + page + heartbeat)
 * open one visit between them, and only the winner writes the audit entry.
 */
async function recordVisit(userId: string, at: Date, userAgent: Promise<string | null>): Promise<void> {
  try {
    const { count } = await prisma.user.updateMany({
      where: {
        id: userId,
        OR: [...nullOrUnset("lastActiveAt").OR, { lastActiveAt: { lt: new Date(at.getTime() - NEW_VISIT_GAP_MS) } }],
      },
      data: { lastActiveAt: at },
    });
    if (count === 0) return;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;
    const device = deviceFromUserAgent(await userAgent);
    // The device is the entry's target so the audit list shows it in-line.
    await logUserAudit(user, () => ({
      action: AUDIT_ACTIONS.APP_OPENED,
      ...(device && { targetType: "Device", targetLabel: device }),
    }));
  } catch (err) {
    console.error("[last-active] failed to record visit", err);
  }
}

function readUserAgent(): Promise<string | null> {
  try {
    // Read while still in the request scope; `after()` in a Server Component
    // can't call headers() itself.
    return headers().then(
      (h) => h.get("user-agent"),
      () => null
    );
  } catch {
    return Promise.resolve(null);
  }
}

/**
 * Records activity for `user` if the stored timestamp is stale. The write is
 * deferred with `after()` so it never adds latency to the response; outside a
 * request scope (scripts, tests) it falls back to fire-and-forget.
 */
export function touchLastActive(user: ActivityUser): void {
  if (!isLastActiveStale(user.lastActiveAt)) return;
  const at = new Date();
  const run = isNewVisit(user.lastActiveAt, at.getTime())
    ? (() => {
        const userAgent = readUserAgent();
        return () => recordVisit(user.id, at, userAgent);
      })()
    : () => writeLastActive(user.id, at);
  try {
    after(run);
  } catch {
    void run();
  }
}
