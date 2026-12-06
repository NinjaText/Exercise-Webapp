import { describe, it, expect } from "vitest";
import { hasStartableContent, pickStartableSession, pickStartableSessionWithContext } from "../session-picker";

// Real scheduledDate values are UTC-midnight-anchored (see lib/utils/calendar-date.ts),
// and so is the viewer's "today" the picker takes (getViewerToday).
const NOW = new Date(Date.UTC(2026, 8, 15)); // the viewer's day, 15 Sep 2026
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

  it("never offers a missed or skipped session — the trainer sees those as Missed / Skipped", () => {
    const missed = session({ id: "missed", scheduledDate: utcDay(0), status: "MISSED" });
    const skipped = session({ id: "skipped", scheduledDate: utcDay(1), status: "SKIPPED" });
    expect(pickStartableSession([missed, skipped], NOW)).toBeNull();
  });

  it("skips a day with no exercises and no video", () => {
    const empty = session({ id: "empty", scheduledDate: utcDay(0), workout: { blocks: [{ exercises: [] }] } });
    const next = session({ id: "next", scheduledDate: utcDay(1), workout: { blocks: [{ exercises: [{ id: "e1" }] }] } });
    expect(pickStartableSession([empty, next], NOW)?.id).toBe("next");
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

  it("falls back to a still-open past session as an overdue catch-up", () => {
    const open = session({ id: "open", scheduledDate: utcDay(-1) });
    const done = session({ id: "done", scheduledDate: utcDay(-2), status: "COMPLETED" });
    expect(pickStartableSessionWithContext([open, done], NOW)).toEqual({ session: open, overdue: true });
  });

  it("does not offer weeks-old Missed sessions as a catch-up", () => {
    const missed = session({ id: "missed", scheduledDate: utcDay(-30), status: "MISSED" });
    expect(pickStartableSessionWithContext([missed], NOW)).toBeNull();
  });

  it("uses the viewer's day, not the server's: today's session is not overdue late in the evening west of UTC", () => {
    // 8 pm on Sep 15 in New York is already Sep 16 in UTC; getViewerToday gives Sep 15.
    const today = session({ id: "today", scheduledDate: utcDay(0) });
    expect(pickStartableSessionWithContext([today], NOW)).toEqual({ session: today, overdue: false });
  });

  it("returns null when every session is completed", () => {
    const done = session({ id: "done", scheduledDate: utcDay(-1), status: "COMPLETED" });
    expect(pickStartableSessionWithContext([done], NOW)).toBeNull();
  });
});

describe("hasStartableContent", () => {
  it("is false only for a workout known to have no exercises and no video", () => {
    expect(hasStartableContent({ blocks: [] })).toBe(false);
    expect(hasStartableContent({ blocks: [{ exercises: [] }] })).toBe(false);
    expect(hasStartableContent({ blocks: [], videoUrl: "https://youtu.be/x" })).toBe(true);
    expect(hasStartableContent({ blocks: [{ exercises: [{}] }] })).toBe(true);
    expect(hasStartableContent(undefined)).toBe(true);
  });
});
