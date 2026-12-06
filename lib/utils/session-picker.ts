import { isVideoWorkout } from "@/lib/utils/follow-along";

/** Any session-like row: the program page's raw records and the dashboard's typed rows. */
type SessionLike = { scheduledDate?: unknown; status?: unknown; workout?: unknown };

export type StartableSessionPick<T extends SessionLike = Record<string, unknown>> = {
  session: T;
  /** The session's day is already behind the client — a catch-up, not "up next". */
  overdue: boolean;
};

/**
 * The one rule every client surface (dashboard "Up next", program page) uses
 * for "what can I start":
 *
 * - Only SCHEDULED / IN_PROGRESS sessions are open. COMPLETED and SKIPPED are
 *   done with; MISSED means the scheduled day is over everywhere (see
 *   MISSED_SESSION_GRACE_HOURS in session.service.ts) — the trainer sees it as
 *   Missed, so the client isn't told "you can still do it today" weeks later.
 *   A missed day can still be opened from the program's Schedule tab.
 * - A past-day session that is still open (yesterday, before the sweep marks
 *   it) is offered as a catch-up only when nothing is scheduled from today on.
 * - A day with no exercises (and no follow-along video) has nothing to start.
 */
const OPEN_STATUSES = new Set(["SCHEDULED", "IN_PROGRESS"]);

type WorkoutContent = {
  videoUrl?: string | null;
  blocks?: { exercises?: unknown[] | null }[] | null;
} | null;

/** False only when the workout is known to have no exercises and no video. */
export function hasStartableContent(workout: WorkoutContent | undefined): boolean {
  if (!workout || !Array.isArray(workout.blocks)) return true;
  if (isVideoWorkout(workout)) return true;
  return workout.blocks.some((b) => (b.exercises?.length ?? 0) > 0);
}

/** UTC-midnight timestamp of a stored (UTC-anchored) scheduled date. */
function calendarDay(value: unknown): number {
  const d = new Date(value as string | Date);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * The session the client's primary "Start Workout" button should target:
 * today's if there is one, else the soonest upcoming, else the earliest
 * still-open past session as a catch-up (`overdue: true`).
 *
 * @param today - The viewer's calendar day, UTC-anchored (getViewerToday on
 *   the server, so server render and hydration agree).
 */
export function pickStartableSessionWithContext<T extends SessionLike>(
  sessions: T[],
  today: Date
): StartableSessionPick<T> | null {
  const todayKey = calendarDay(today);
  const open = sessions
    .filter(
      (s) =>
        OPEN_STATUSES.has(s.status as string) &&
        hasStartableContent(s.workout as WorkoutContent | undefined)
    )
    .sort((a, b) => calendarDay(a.scheduledDate) - calendarDay(b.scheduledDate));

  const upcoming = open.find((s) => calendarDay(s.scheduledDate) >= todayKey);
  if (upcoming) return { session: upcoming, overdue: false };

  const overdue = open.find((s) => calendarDay(s.scheduledDate) < todayKey);
  return overdue ? { session: overdue, overdue: true } : null;
}

/** Today's or the soonest upcoming open session; null when only past ones remain. */
export function pickStartableSession<T extends SessionLike>(
  sessions: T[],
  today: Date
): T | null {
  const pick = pickStartableSessionWithContext(sessions, today);
  return pick && !pick.overdue ? pick.session : null;
}
