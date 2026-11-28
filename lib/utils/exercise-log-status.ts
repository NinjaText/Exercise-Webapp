/**
 * One definition of what a SessionExerciseLog's set logs mean, shared by the
 * server action that stamps `SessionExerciseLog.status`, both client trackers
 * and the trainer's session review — so "skipped" can never read as "done" on
 * one surface and not another.
 *
 * A skipped set is stored as a 0-rep log with the reason in `notes` (there is
 * no dedicated column), so the skip signal is derived from the log itself.
 */

export type ExerciseLogStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED" | "SKIPPED";

export interface SetLogLike {
  setIndex: number;
  actualReps?: number | null;
  actualDuration?: number | null;
  actualDistance?: number | null;
}

/** A set the client explicitly skipped: 0 reps with no duration or distance logged. */
export function isSkippedSetLog(log: {
  actualReps?: number | null;
  actualDuration?: number | null;
  actualDistance?: number | null;
}): boolean {
  return log.actualReps === 0 && log.actualDuration == null && log.actualDistance == null;
}

export interface SetLogSummary {
  /** Prescribed sets logged with real work. */
  done: number;
  /** Prescribed sets the client skipped. */
  skipped: number;
  status: ExerciseLogStatus;
}

/**
 * Derives an exercise's status from its set logs against the prescribed set
 * count. Only prescribed indexes count (extra sets a client adds never make
 * an exercise "more complete").
 *
 * - COMPLETED: every prescribed set has real work logged.
 * - SKIPPED: every prescribed set is resolved and at least one was skipped —
 *   the client moved on without finishing it, so it never counts as done.
 * - IN_PROGRESS: some sets resolved, some still open.
 * - PENDING: nothing logged yet.
 */
export function summarizeSetLogs(setCount: number, setLogs: SetLogLike[]): SetLogSummary {
  const seen = new Set<number>();
  let done = 0;
  let skipped = 0;
  for (const log of setLogs) {
    if (setCount > 0 && log.setIndex >= setCount) continue;
    if (seen.has(log.setIndex)) continue;
    seen.add(log.setIndex);
    if (isSkippedSetLog(log)) skipped += 1;
    else done += 1;
  }

  const resolved = done + skipped;
  let status: ExerciseLogStatus;
  if (resolved === 0) status = "PENDING";
  else if (skipped === 0 && done >= Math.max(1, setCount)) status = "COMPLETED";
  else if (resolved >= Math.max(1, setCount)) status = skipped > 0 ? "SKIPPED" : "COMPLETED";
  else status = "IN_PROGRESS";

  return { done, skipped, status };
}

export function deriveExerciseLogStatus(setCount: number, setLogs: SetLogLike[]): ExerciseLogStatus {
  return summarizeSetLogs(setCount, setLogs).status;
}

const CIRCUIT_TYPES = new Set(["CIRCUIT", "SUPERSET", "WARMUP", "COOLDOWN"]);

/**
 * How many set logs an exercise needs before it is complete — the same rule
 * the checklist tracker uses: a circuit exercise is logged once per round,
 * an Interval Run once per segment, everything else once per prescribed set.
 */
export function prescribedSetCount(
  block: { type: string; rounds?: number | null },
  exercise: { activityType?: string | null; sets: unknown[] }
): number {
  if ((exercise.activityType || "STRENGTH") === "INTERVAL_RUN") return exercise.sets.length;
  return CIRCUIT_TYPES.has(block.type.toUpperCase())
    ? Math.max(1, block.rounds ?? 1)
    : exercise.sets.length;
}

/** Upper bound on sets written for one exercise, whatever a client sends. */
export const MAX_SETS_PER_EXERCISE = 50;

/** Clamps a client-supplied set count to a sane integer range. */
export function clampSetCount(setCount: number): number {
  const n = Math.floor(Number(setCount));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_SETS_PER_EXERCISE);
}
