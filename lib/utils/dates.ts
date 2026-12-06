/**
 * The one date-formatting module (UI standard 8, 2026-12-04).
 *
 * Standard formats (US month-first, date-fns tokens):
 *   date       "MMM d, yyyy"          Dec 5, 2026          formatDate
 *   short      "MMM d"                Dec 5                formatShortDate
 *   weekday    "EEE, MMM d"           Fri, Dec 5           formatWeekdayDate
 *   date-time  "MMM d, yyyy, h:mm a"  Dec 5, 2026, 3:04 PM formatDateTime
 *   time       "h:mm a"               3:04 PM              formatTime
 *   relative   "3 days ago"                                formatRelative / formatRelativeTime
 * Empty or invalid input renders as "—" (EMPTY_DATE).
 *
 * lib/utils/formatting.ts re-exports the date helpers it used to define, so
 * existing imports keep working. New code should import from here.
 *
 * Note: these format in the runtime's timezone. In a server component that is
 * the server's zone — format on the client (or pass a calendar-date) when the
 * viewer's local day matters.
 */
import { differenceInCalendarDays, format, formatDistanceToNowStrict, isValid, parseISO } from "date-fns";

export const DATE_FORMATS = {
  date: "MMM d, yyyy",
  short: "MMM d",
  weekday: "EEE, MMM d",
  dateTime: "MMM d, yyyy, h:mm a",
  time: "h:mm a",
} as const;

/** Rendered for a missing or invalid date. */
export const EMPTY_DATE = "—";

export type DateInput = Date | string | number | null | undefined;

/**
 * Parses a date input. ISO strings go through parseISO so a date-only
 * "2026-12-05" is that local day (new Date() would read it as UTC midnight).
 * Returns null for empty or invalid input.
 */
export function toDate(input: DateInput): Date | null {
  if (input === null || input === undefined || input === "") return null;
  let d: Date;
  if (typeof input === "string") {
    d = parseISO(input);
    if (!isValid(d)) d = new Date(input);
  } else {
    d = new Date(input);
  }
  return isValid(d) ? d : null;
}

/** Formats with a date-fns pattern, or "—" when empty/invalid. */
export function formatWith(input: DateInput, pattern: string, empty = EMPTY_DATE): string {
  const d = toDate(input);
  return d ? format(d, pattern) : empty;
}

/** "Dec 5, 2026" */
export function formatDate(input: DateInput): string {
  return formatWith(input, DATE_FORMATS.date);
}

/** "Dec 5" */
export function formatShortDate(input: DateInput): string {
  return formatWith(input, DATE_FORMATS.short);
}

/** "Fri, Dec 5" */
export function formatWeekdayDate(input: DateInput): string {
  return formatWith(input, DATE_FORMATS.weekday);
}

/** "Dec 5, 2026, 3:04 PM" */
export function formatDateTime(input: DateInput): string {
  return formatWith(input, DATE_FORMATS.dateTime);
}

/** "3:04 PM" */
export function formatTime(input: DateInput): string {
  return formatWith(input, DATE_FORMATS.time);
}

/** "3 days ago" / "in 2 hours" — unbounded distance, for prose. */
export function formatRelative(input: DateInput): string {
  const d = toDate(input);
  return d ? formatDistanceToNowStrict(d, { addSuffix: true }) : EMPTY_DATE;
}

/**
 * Timestamp-column relative time: "just now", "5 minutes ago", "3 hours ago",
 * "3 days ago", then the plain date ("Dec 5, 2026") after a week.
 */
export function formatRelativeTime(input: DateInput): string {
  const d = toDate(input);
  if (!d) return EMPTY_DATE;
  const diffMs = Date.now() - d.getTime();
  if (diffMs < 60_000) return "just now";
  if (diffMs < 7 * 86_400_000) return formatDistanceToNowStrict(d, { addSuffix: true });
  return format(d, DATE_FORMATS.date);
}

/**
 * Long-form day-granularity relative label — "today", "yesterday", "3 days ago".
 *
 * Reads as prose inside a sentence, e.g. "Active 3 days ago" on the
 * dashboard's per-client workout rows. Falls back to the plain date after 30
 * days, and to "no activity yet" when there is no date.
 */
export function formatDaysAgoLong(input: DateInput): string {
  const target = toDate(input);
  if (!target) return "no activity yet";

  const days = differenceInCalendarDays(new Date(), target);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return format(target, DATE_FORMATS.date);
}
