/**
 * The viewer's LOCAL calendar day, expressed in the app's UTC-anchored
 * convention (see lib/utils/calendar-date.ts): "Nov 27" is
 * `2026-11-27T00:00:00.000Z` whatever timezone the client is in.
 *
 * Habits, nutrition and reflections all key their rows by calendar day, so
 * "today" has to be the day on the client's wall clock — not the server's UTC
 * date, which is a day off for every user in the evening (Americas) or early
 * morning (east of UTC). The browser knows its IANA zone; the server learns it
 * from the `mia_tz` cookie (components/shared/timezone-cookie.tsx) and from the
 * "YYYY-MM-DD" keys client components send with their writes.
 */

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Cookie carrying the viewer's IANA timezone (e.g. "America/New_York"). */
export const TIMEZONE_COOKIE = "mia_tz";

/** "YYYY-MM-DD" of `now` on the wall clock in `timeZone`; UTC when the zone is unknown or invalid. */
export function localDayKey(now: Date = new Date(), timeZone?: string | null): string {
  if (timeZone) {
    try {
      // en-CA formats as ISO-style YYYY-MM-DD.
      return new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(now);
    } catch {
      // Unknown zone string — fall through to UTC.
    }
  }
  return now.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" of `now` on the browser's own wall clock. */
export function browserDayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Parses a "YYYY-MM-DD" key into its UTC-midnight Date, or null when malformed. */
export function dayKeyToUtcDate(key: string): Date | null {
  if (!DATE_KEY_PATTERN.test(key)) return null;
  const date = new Date(`${key}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== key) return null;
  return date;
}

/** The viewer's local calendar day as a UTC-anchored Date. */
export function localDayInZone(now: Date = new Date(), timeZone?: string | null): Date {
  return dayKeyToUtcDate(localDayKey(now, timeZone)) ?? dayKeyToUtcDate(now.toISOString().slice(0, 10))!;
}

/** The browser's own IANA timezone, or null when the runtime can't say. */
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}
