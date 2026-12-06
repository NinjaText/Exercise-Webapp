"use client";

import { DATE_FORMATS, formatWith, toDate, type DateInput } from "@/lib/utils/dates";

type LocalDateFormat = keyof typeof DATE_FORMATS | "long";

const PATTERNS: Record<LocalDateFormat, string> = {
  ...DATE_FORMATS,
  /** "Friday, December 5, 2026" — page-header dates. */
  long: "EEEE, MMMM d, yyyy",
};

interface LocalDateProps {
  value: DateInput;
  /** One of the standard formats (UI standard 8). Defaults to "date" ("MMM d, yyyy"). */
  format?: LocalDateFormat;
  className?: string;
}

/**
 * Formats a date in the VIEWER's timezone. Server components format in the
 * server's zone (UTC on Vercel), which can show the wrong day; render this
 * instead and pass the Date/ISO string through. The server-rendered text can
 * differ from the client's by a day near midnight, so hydration warnings on
 * the text are suppressed.
 */
export function LocalDate({ value, format = "date", className }: LocalDateProps) {
  const d = toDate(value);
  return (
    <time
      dateTime={d ? d.toISOString() : undefined}
      className={className}
      suppressHydrationWarning
    >
      {formatWith(value, PATTERNS[format])}
    </time>
  );
}
