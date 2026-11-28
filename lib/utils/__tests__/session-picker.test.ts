import { describe, it, expect } from "vitest";
import { pickStartableSession, pickStartableSessionWithContext } from "../session-picker";

// Real scheduledDate values are UTC-midnight-anchored (see lib/utils/calendar-date.ts),
// so the fixtures must be too — otherwise this suite fails in UTC+13/+14, where a
// UTC-noon instant already belongs to the next local day.
const NOW = new Date(2026, 8, 15, 12, 0, 0); // local noon, 15 Sep 2026
const utcDay = (offsetDays: number) => new Date(Date.UTC(2026, 8, 15 + offsetDays));

function session(over: Record<string, unknown>) {
  return { id: "s1", scheduledDate: utcDay(0), status: "SCHEDULED", ...over };
}

describe("pickStartableSession", () => {
  it("returns today's scheduled session when one exists", () => {
    const today = session({ id: "today", scheduledDate: utcDay(0) });
    const later = session({ id: "later", scheduledDate: utcDay(2) });
    expect(pickStartableSession([later, today], NOW)?.id).toBe("today");
  });

  it("falls back to the soonest future session", () => {
    const soon = session({ id: "soon", scheduledDate: utcDay(1) });
    const far = session({ id: "far", scheduledDate: utcDay(5) });
    expect(pickStartableSession([far, soon], NOW)?.id).toBe("soon");
  });

  it("ignores completed sessions", () => {
    const done = session({ id: "done", scheduledDate: utcDay(0), status: "COMPLETED" });
    expect(pickStartableSession([done], NOW)).toBeNull();
  });

  it("still offers a missed session — missed is startable, only completed is final", () => {
    const missed = session({ id: "missed", scheduledDate: utcDay(0), status: "MISSED" });
    expect(pickStartableSession([missed], NOW)?.id).toBe("missed");
  });

  it("ignores past sessions that were never completed", () => {
    const past = session({ id: "past", scheduledDate: utcDay(-3) });
    expect(pickStartableSession([past], NOW)).toBeNull();
  });

  it("returns null for an empty list", () => {
    expect(pickStartableSession([], NOW)).toBeNull();
  });
});

describe("pickStartableSessionWithContext", () => {
  it("prefers today's / upcoming sessions and flags them as not overdue", () => {
    const past = session({ id: "past", scheduledDate: utcDay(-3) });
    const today = session({ id: "today", scheduledDate: utcDay(0) });
    expect(pickStartableSessionWithContext([past, today], NOW)).toEqual({ session: today, overdue: false });
  });

  it("falls back to the earliest unfinished past session as an overdue catch-up", () => {
    // A club member's starter program whose dates slipped by must still be startable.
    const missed = session({ id: "missed", scheduledDate: utcDay(-30), status: "MISSED" });
    const older = session({ id: "older", scheduledDate: utcDay(-31) });
    const done = session({ id: "done", scheduledDate: utcDay(-32), status: "COMPLETED" });
    expect(pickStartableSessionWithContext([missed, older, done], NOW)).toEqual({ session: older, overdue: true });
  });

  it("returns null when every session is completed", () => {
    const done = session({ id: "done", scheduledDate: utcDay(-1), status: "COMPLETED" });
    expect(pickStartableSessionWithContext([done], NOW)).toBeNull();
  });
});
