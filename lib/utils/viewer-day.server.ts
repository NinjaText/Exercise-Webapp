// Server-side only (reads request cookies); deliberately not marked with
// "server-only" so action modules that import it stay importable under Vitest.
import { cookies } from "next/headers";
import { localDayInZone, TIMEZONE_COOKIE } from "@/lib/utils/local-day";

/** The viewer's IANA timezone from the `mia_tz` cookie, or null before the browser has set it. */
export async function getViewerTimeZone(): Promise<string | null> {
  try {
    const value = (await cookies()).get(TIMEZONE_COOKIE)?.value;
    return value && value.length <= 64 ? value : null;
  } catch {
    // Outside a request scope (e.g. a cron) there is no viewer.
    return null;
  }
}

/**
 * "Today" on the viewer's wall clock as a UTC-anchored calendar day — what
 * every server-rendered "done today" / "logged today" check should use
 * instead of `new Date()`, which is the server's UTC day.
 */
export async function getViewerToday(now: Date = new Date()): Promise<Date> {
  return localDayInZone(now, await getViewerTimeZone());
}
