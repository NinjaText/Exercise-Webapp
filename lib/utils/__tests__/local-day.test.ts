import { describe, it, expect } from "vitest";
import { localDayKey, localDayInZone, dayKeyToUtcDate, browserDayKey } from "../local-day";

describe("localDayKey", () => {
  // 2026-11-26T19:24:00Z is already Nov 27 in Karachi (UTC+5) and still Nov 26 in New York.
  const instant = new Date("2026-11-26T19:24:00.000Z");

  it("returns the calendar day on the wall clock of the given zone", () => {
    expect(localDayKey(instant, "Asia/Karachi")).toBe("2026-11-27");
    expect(localDayKey(instant, "America/New_York")).toBe("2026-11-26");
    expect(localDayKey(instant, "UTC")).toBe("2026-11-26");
  });

  it("falls back to the UTC day for a missing or invalid zone", () => {
    expect(localDayKey(instant)).toBe("2026-11-26");
    expect(localDayKey(instant, null)).toBe("2026-11-26");
    expect(localDayKey(instant, "Not/AZone")).toBe("2026-11-26");
  });
});

describe("localDayInZone", () => {
  it("anchors the local day at UTC midnight", () => {
    const day = localDayInZone(new Date("2026-11-26T19:24:00.000Z"), "Asia/Karachi");
    expect(day.toISOString()).toBe("2026-11-27T00:00:00.000Z");
  });
});

describe("dayKeyToUtcDate", () => {
  it("parses a valid key and rejects malformed or impossible dates", () => {
    expect(dayKeyToUtcDate("2026-02-28")?.toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(dayKeyToUtcDate("2026-02-30")).toBeNull();
    expect(dayKeyToUtcDate("26-02-28")).toBeNull();
    expect(dayKeyToUtcDate("")).toBeNull();
  });
});

describe("browserDayKey", () => {
  it("uses local wall-clock components", () => {
    const local = new Date(2026, 10, 27, 0, 21); // Nov 27 00:21 local
    expect(browserDayKey(local)).toBe("2026-11-27");
  });
});
