import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EMPTY_DATE,
  formatDate,
  formatDateTime,
  formatDaysAgoLong,
  formatRelative,
  formatRelativeTime,
  formatShortDate,
  formatTime,
  formatWeekdayDate,
  toDate,
} from "../dates";
import * as formatting from "../formatting";

const D = new Date(2026, 11, 5, 15, 4); // Sat Dec 5 2026, 3:04 PM local

describe("standard date formats", () => {
  it("formats each standard pattern", () => {
    expect(formatDate(D)).toBe("Dec 5, 2026");
    expect(formatShortDate(D)).toBe("Dec 5");
    expect(formatWeekdayDate(D)).toBe("Sat, Dec 5");
    expect(formatDateTime(D)).toBe("Dec 5, 2026, 3:04 PM");
    expect(formatTime(D)).toBe("3:04 PM");
  });

  it("renders an em dash for empty or invalid input", () => {
    for (const v of [null, undefined, "", "not a date"]) {
      expect(formatDate(v)).toBe(EMPTY_DATE);
      expect(formatDateTime(v)).toBe(EMPTY_DATE);
      expect(formatRelative(v)).toBe(EMPTY_DATE);
      expect(formatRelativeTime(v)).toBe(EMPTY_DATE);
    }
    expect(EMPTY_DATE).toBe("—");
  });

  it("reads a date-only ISO string as that local day", () => {
    expect(formatDate("2026-12-05")).toBe("Dec 5, 2026");
    expect(toDate("2026-12-05")?.getDate()).toBe(5);
  });
});

describe("relative formats", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(D);
  });
  afterEach(() => vi.useRealTimers());

  it("formatRelativeTime uses long words, then the date after a week", () => {
    expect(formatRelativeTime(new Date(D.getTime() - 20_000))).toBe("just now");
    expect(formatRelativeTime(new Date(D.getTime() - 5 * 60_000))).toBe("5 minutes ago");
    expect(formatRelativeTime(new Date(D.getTime() - 3 * 3_600_000))).toBe("3 hours ago");
    expect(formatRelativeTime(new Date(D.getTime() - 3 * 86_400_000))).toBe("3 days ago");
    expect(formatRelativeTime(new Date(2026, 10, 1))).toBe("Nov 1, 2026");
  });

  it("formatRelative is unbounded", () => {
    expect(formatRelative(new Date(2026, 9, 5, 15, 4))).toBe("2 months ago");
  });

  it("formatDaysAgoLong counts calendar days", () => {
    expect(formatDaysAgoLong(new Date(2026, 11, 5, 1))).toBe("today");
    expect(formatDaysAgoLong(new Date(2026, 11, 4, 23))).toBe("yesterday");
    expect(formatDaysAgoLong(new Date(2026, 11, 2))).toBe("3 days ago");
    expect(formatDaysAgoLong(null)).toBe("no activity yet");
  });
});

describe("lib/utils/formatting re-exports", () => {
  it("re-exports the date helpers from dates.ts", () => {
    expect(formatting.formatDate).toBe(formatDate);
    expect(formatting.formatDateTime).toBe(formatDateTime);
    expect(formatting.formatRelativeTime).toBe(formatRelativeTime);
    expect(formatting.formatDaysAgoLong).toBe(formatDaysAgoLong);
  });
});
