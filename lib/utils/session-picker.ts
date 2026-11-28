import { toLocalCalendarDate } from "@/lib/utils/calendar-date";

export type StartableSessionPick = {
  session: Record<string, unknown>;
  /** The session's day is already behind the client — a catch-up, not "up next". */
  overdue: boolean;
};

const byScheduledDate = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  toLocalCalendarDate(a.scheduledDate as string | Date).getTime() -
  toLocalCalendarDate(b.scheduledDate as string | Date).getTime();

/**
 * The session the client's primary "Start Workout" button should target:
 * today's if there is one, else the soonest upcoming. Completed sessions are
 * never startable.
 *
 * When nothing is scheduled from today on, the earliest unfinished session
 * still waiting in the past is offered as a catch-up (`overdue: true`) —
 * a self-serve member whose starter program dates have slipped by must still
 * have a way to start it from the program page.
 */
export function pickStartableSessionWithContext(
  sessions: Record<string, unknown>[],
  now: Date
): StartableSessionPick | null {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const open = sessions.filter((s) => (s.status as string) !== "COMPLETED");
  const upcoming = open
    .filter((s) => toLocalCalendarDate(s.scheduledDate as string | Date).getTime() >= startOfToday.getTime())
    .sort(byScheduledDate);
  if (upcoming[0]) return { session: upcoming[0], overdue: false };

  const overdue = open
    .filter((s) => toLocalCalendarDate(s.scheduledDate as string | Date).getTime() < startOfToday.getTime())
    .sort(byScheduledDate);
  return overdue[0] ? { session: overdue[0], overdue: true } : null;
}

/** Today's or the soonest upcoming unfinished session; null when only past ones remain. */
export function pickStartableSession(
  sessions: Record<string, unknown>[],
  now: Date
): Record<string, unknown> | null {
  const pick = pickStartableSessionWithContext(sessions, now);
  return pick && !pick.overdue ? pick.session : null;
}
