import { prisma } from "@/lib/prisma";
import { localDayInZone } from "@/lib/utils/local-day";

/**
 * How long after a session's scheduled date we wait before marking it
 * "missed". `WorkoutSessionV2.scheduledDate` is a UTC-midnight-anchored
 * calendar day (see lib/utils/calendar-date.ts) — "Dec 4" is
 * `2026-12-04T00:00Z` — not a real instant, and no timezone is stored per user.
 *
 * 48 hours is "the scheduled day has ended everywhere, plus margin": the last
 * place on Earth (UTC-12) finishes Dec 4 at Dec 5 12:00Z, i.e. 36h after the
 * stored value. The previous 24h cutoff fired at 00:00 UTC on the scheduled
 * day itself — 4 pm in California — so US clients saw today's workout as
 * Missed before their day was over. Until that grace runs out, a past-day
 * session is still open and shows as a "Catch up" (lib/utils/session-picker.ts).
 */
export const MISSED_SESSION_GRACE_HOURS = 48;

/**
 * How long an IN_PROGRESS session may sit untouched after `startedAt` (a real
 * instant, unlike scheduledDate) before the sweep treats it as abandoned.
 */
export const STALE_IN_PROGRESS_HOURS = 24;

/**
 * An archived program's not-yet-started sessions are off the schedule:
 * archiving deletes them (program.service.ts deleteProgram), and this keeps
 * any left over from before that fix off calendars and out of the sweep.
 */
const NOT_OPEN_ON_ARCHIVED_PROGRAM = {
  OR: [
    { status: { not: "SCHEDULED" } },
    { workout: { program: { status: { not: "ARCHIVED" as const } } } },
  ],
};

export type ScheduleVariance = "ON_TIME" | "EARLY" | "DELAYED";

/**
 * Compares the calendar day `completedAt` fell on — on the client's wall clock
 * when `timeZone` is known (the `mia_tz` cookie, see
 * lib/utils/viewer-day.server.ts), else UTC — to the UTC-midnight-anchored
 * `scheduledDate`. A US client finishing at 8 pm is on time, not DELAYED.
 */
export function computeScheduleVariance(
  scheduledDate: Date,
  completedAt: Date,
  timeZone?: string | null
): ScheduleVariance {
  const scheduledDay = Date.UTC(
    scheduledDate.getUTCFullYear(),
    scheduledDate.getUTCMonth(),
    scheduledDate.getUTCDate()
  );
  const completedDay = localDayInZone(completedAt, timeZone).getTime();

  if (completedDay === scheduledDay) return "ON_TIME";
  return completedDay < scheduledDay ? "EARLY" : "DELAYED";
}

const ADHERENCE_SESSION_LIMIT = 100;

export async function getClientPastSessions(clientId: string) {
  await markPastDueSessionsMissed(new Date(), { clientId });
  return prisma.workoutSessionV2.findMany({
    where: {
      clientId,
      scheduledDate: { lte: new Date() },
    },
    include: {
      workout: {
        select: {
          name: true,
          program: { select: { name: true } },
        },
      },
    },
    orderBy: { scheduledDate: "desc" },
    take: ADHERENCE_SESSION_LIMIT,
  });
}

export function computeAdherenceStats(
  sessions: { status: string; overallRPE: number | null }[]
) {
  const total = sessions.length;
  const completed = sessions.filter((s) => s.status === "COMPLETED").length;
  const missed = sessions.filter((s) => s.status === "MISSED").length;
  const skipped = sessions.filter((s) => s.status === "SKIPPED").length;
  const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

  const sessionsWithRPE = sessions.filter((s) => s.overallRPE != null);
  const avgRPE =
    sessionsWithRPE.length > 0
      ? Math.round(
          (sessionsWithRPE.reduce((sum, s) => sum + (s.overallRPE ?? 0), 0) /
            sessionsWithRPE.length) *
            10
        ) / 10
      : null;

  return { total, completed, missed, skipped, completionRate, avgRPE };
}

export async function getSessionsForClient(
  clientId: string,
  options?: { from?: Date; to?: Date }
) {
  // Calendar list view: callers only need enough to render a session pill
  // (id/date/status) and count exercises per workout block. Full session
  // detail (sets, exercise records, exercise logs, feedback) is loaded lazily
  // per-session via getSessionById/getSessionWithWorkout when a session is
  // actually opened — fetching that depth for every session up front was
  // the cause of a 44s+ page load with no benefit, since it was discarded
  // unused by every caller.
  await markPastDueSessionsMissed(new Date(), { clientId });
  return prisma.workoutSessionV2.findMany({
    where: {
      clientId,
      ...(options?.from || options?.to
        ? {
            scheduledDate: {
              ...(options?.from && { gte: options.from }),
              ...(options?.to && { lte: options.to }),
            },
          }
        : {}),
    },
    select: {
      id: true,
      scheduledDate: true,
      status: true,
      workout: {
        select: {
          id: true,
          name: true,
          videoUrl: true,
          videoDurationSec: true,
          program: { select: { trainerId: true } },
          blocks: {
            select: {
              exercises: {
                select: { id: true },
                orderBy: { orderIndex: "asc" },
              },
            },
            orderBy: { orderIndex: "asc" },
          },
        },
      },
    },
    orderBy: { scheduledDate: "asc" },
  });
}

/** How many months either side of "now" the client's calendar view spans. */
const CALENDAR_WINDOW_MONTHS = 1;

/**
 * The month range the client's schedule surfaces load. Shared by the dashboard
 * (week strip + "next workout" hero) and the /calendar month view so the two
 * can never disagree about which sessions exist.
 */
export function getClientCalendarWindow(now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getFullYear(), now.getMonth() - CALENDAR_WINDOW_MONTHS, 1),
    to: new Date(now.getFullYear(), now.getMonth() + CALENDAR_WINDOW_MONTHS + 1, 0, 23, 59, 59),
  };
}

export type ClientCalendarSession = Awaited<
  ReturnType<typeof getClientCalendarSessions>
>[number];

/**
 * Sessions for a client's own calendar/schedule widgets. Selects only what a
 * day cell needs (date, status, workout label, exercise count) — full session
 * detail is loaded per-session via getSessionById when one is actually opened.
 *
 * Includes On-Demand ("Resource") sessions on purpose: once a client has
 * actually started one it belongs on their calendar. Only *compliance*
 * calculations exclude Resources (see dashboard-insights.service.ts).
 */
export async function getClientCalendarSessions(
  clientId: string,
  window: { from: Date; to: Date }
) {
  // Overdue sessions read as Missed here rather than "Scheduled" forever.
  await markPastDueSessionsMissed(new Date(), { clientId });
  return prisma.workoutSessionV2.findMany({
    where: {
      clientId,
      scheduledDate: { gte: window.from, lte: window.to },
      ...NOT_OPEN_ON_ARCHIVED_PROGRAM,
    },
    select: {
      id: true,
      scheduledDate: true,
      status: true,
      workout: {
        select: {
          name: true,
          dayIndex: true,
          weekIndex: true,
          estimatedMinutes: true,
          // Follow-along days show "Follow-along · N min" instead of "0 exercises".
          videoUrl: true,
          videoDurationSec: true,
          program: { select: { contentFormat: true } },
          blocks: {
            select: { exercises: { select: { id: true } } },
          },
        },
      },
    },
    orderBy: { scheduledDate: "asc" },
  });
}

export async function getSessionById(sessionId: string) {
  return prisma.workoutSessionV2.findUnique({
    where: { id: sessionId },
    include: {
      workout: {
        include: {
          program: { select: { id: true, name: true } },
          blocks: {
            include: {
              exercises: {
                include: {
                  exercise: { include: { media: true } },
                  sets: { orderBy: { orderIndex: "asc" } },
                },
                orderBy: { orderIndex: "asc" },
              },
            },
            orderBy: { orderIndex: "asc" },
          },
        },
      },
      exerciseLogs: {
        include: { setLogs: { orderBy: { setIndex: "asc" } } },
        orderBy: { orderIndex: "asc" },
      },
      feedback: true,
    },
  });
}

export type RescheduledBy = "client" | "coach" | "system";

export async function rescheduleSession(
  sessionId: string,
  newDate: Date,
  rescheduledBy: RescheduledBy
) {
  const existing = await prisma.workoutSessionV2.findUnique({
    where: { id: sessionId },
    select: {
      scheduledDate: true,
      originalScheduledDate: true,
      status: true,
      completedAt: true,
    },
  });
  if (!existing) {
    throw new Error(`Session ${sessionId} not found`);
  }

  return prisma.workoutSessionV2.update({
    where: { id: sessionId },
    data: {
      originalScheduledDate: existing.originalScheduledDate ?? existing.scheduledDate,
      rescheduledBy,
      rescheduledAt: new Date(),
      scheduledDate: newDate,
      ...(existing.status === "COMPLETED" && existing.completedAt
        ? { scheduleVariance: computeScheduleVariance(newDate, existing.completedAt) }
        : {}),
    },
  });
}

export async function updateSessionStatus(
  sessionId: string,
  status: string,
  data?: {
    startedAt?: Date;
    completedAt?: Date;
    overallRPE?: number;
    overallNotes?: string;
    durationMinutes?: number;
  }
) {
  return prisma.workoutSessionV2.update({
    where: { id: sessionId },
    data: { status, ...data },
  });
}

export async function logExercise(
  sessionId: string,
  blockExerciseId: string,
  orderIndex: number,
  setLogs: {
    setIndex: number;
    actualReps?: number;
    actualWeight?: number;
    actualDuration?: number;
    actualRPE?: number;
    notes?: string;
  }[]
) {
  return prisma.sessionExerciseLog.create({
    data: {
      sessionId,
      blockExerciseId,
      orderIndex,
      status: "COMPLETED",
      completedAt: new Date(),
      setLogs: {
        create: setLogs.map((sl) => ({
          ...sl,
          completedAt: new Date(),
        })),
      },
    },
    include: { setLogs: true },
  });
}

export async function submitSessionFeedback(
  sessionId: string,
  clientId: string,
  rating: string,
  comment?: string
) {
  return prisma.sessionFeedback.create({
    data: {
      sessionId,
      clientId,
      rating: rating as "FELT_GOOD" | "MILD_DISCOMFORT" | "PAINFUL" | "UNSURE_HOW_TO_PERFORM",
      comment,
    },
  });
}

export async function getSessionsForTrainer(
  trainerId: string,
  options?: { from?: Date; to?: Date; clientId?: string }
) {
  await markPastDueSessionsMissed(new Date(), options?.clientId ? { clientId: options.clientId } : { trainerId });
  return prisma.workoutSessionV2.findMany({
    where: {
      workout: {
        program: { trainerId },
      },
      ...(options?.clientId && { clientId: options.clientId }),
      ...NOT_OPEN_ON_ARCHIVED_PROGRAM,
      ...(options?.from || options?.to
        ? {
            scheduledDate: {
              ...(options?.from && { gte: options.from }),
              ...(options?.to && { lte: options.to }),
            },
          }
        : {}),
    },
    include: {
      client: { select: { id: true, firstName: true, lastName: true, email: true } },
      workout: {
        include: {
          // `schedulingType` lets callers drop On-Demand ("Resource") sessions,
          // which have no schedule and must not read as scheduled work.
          program: { select: { id: true, name: true, schedulingType: true } },
        },
      },
    },
    orderBy: { scheduledDate: "asc" },
  });
}

export type MissedSweepScope = {
  /** Only this client's sessions. */
  clientId?: string;
  /** Only sessions of programs this trainer owns. */
  trainerId?: string;
};

/**
 * Marks every overdue session as `"MISSED"`:
 *
 * - still-`SCHEDULED` sessions whose scheduled calendar day is more than
 *   {@link MISSED_SESSION_GRACE_HOURS} in the past, i.e. over in every
 *   timezone (any program type — a Resource never has a pre-generated
 *   SCHEDULED row; archived programs are skipped);
 * - stale `IN_PROGRESS` sessions of *scheduled* programs, i.e. started more
 *   than {@link STALE_IN_PROGRESS_HOURS} ago and never finished. Their logs are kept and a
 *   MISSED session is still startable, so the client can pick it back up —
 *   the fresh `startedAt` then also keeps "minutes exercised" honest.
 *   On-Demand runs are left alone: they have no schedule to miss.
 *
 * The query is intentionally stateless — it asks "which sessions are now past
 * their grace period?" — so it both catches newly overdue sessions and
 * retroactively fixes any that were already overdue. It never touches
 * COMPLETED / MISSED / SKIPPED sessions.
 *
 * Driven by the `/api/cron/mark-missed-sessions` cron route, and also run
 * (scoped) by the session read paths below so every surface agrees even when
 * the cron hasn't fired yet.
 *
 * @param now - Injectable "current time" for deterministic testing; defaults to
 *   the real current time in production.
 * @returns The number of sessions transitioned to MISSED.
 */
export async function markPastDueSessionsMissed(
  now: Date = new Date(),
  scope: MissedSweepScope = {}
): Promise<{ markedMissed: number }> {
  const cutoff = new Date(
    now.getTime() - MISSED_SESSION_GRACE_HOURS * 60 * 60 * 1000
  );
  const staleStartCutoff = new Date(
    now.getTime() - STALE_IN_PROGRESS_HOURS * 60 * 60 * 1000
  );

  const overdue = await prisma.workoutSessionV2.findMany({
    where: {
      ...(scope.clientId && { clientId: scope.clientId }),
      ...(scope.trainerId && { workout: { program: { trainerId: scope.trainerId } } }),
      scheduledDate: { lt: cutoff },
      OR: [
        // An archived program's leftover rows aren't on anyone's schedule.
        { status: "SCHEDULED", workout: { program: { status: { not: "ARCHIVED" } } } },
        {
          status: "IN_PROGRESS",
          OR: [{ startedAt: null }, { startedAt: { lt: staleStartCutoff } }],
          // Legacy programs have no schedulingType (null or unset) and are Scheduled.
          workout: {
            program: {
              OR: [{ schedulingType: "SCHEDULED" }, { schedulingType: null }, { schedulingType: { isSet: false } }],
            },
          },
        },
      ],
    },
    select: { id: true },
  });
  if (overdue.length === 0) return { markedMissed: 0 };

  const result = await prisma.workoutSessionV2.updateMany({
    where: { id: { in: overdue.map((s) => s.id) } },
    data: { status: "MISSED" },
  });

  return { markedMissed: result.count };
}

export async function getUpcomingSessions(clientId: string, limit = 5) {
  return prisma.workoutSessionV2.findMany({
    where: {
      clientId,
      status: "SCHEDULED",
      scheduledDate: { gte: new Date() },
    },
    include: {
      workout: {
        include: {
          program: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { scheduledDate: "asc" },
    take: limit,
  });
}
