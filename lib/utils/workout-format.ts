/**
 * Workout label/meta formatting shared by every client-facing surface that
 * summarises a workout in one line — the dashboard hero, the week strip, and
 * the Programs page's "Next Workout" block.
 *
 * Lives in lib/utils (not inside a component) so these stay pure and unit
 * testable; client-dashboard.tsx re-exports them for its existing callers.
 */

import {
  isVideoWorkout,
  isFollowAlongProgram,
  formatFollowAlongMetaLine,
  dayNumberFromIndices,
} from "@/lib/utils/follow-along";

/**
 * "Week 2: Upper Body" — omitted when the workout carries no week index.
 * A follow-along video day counts days across the whole run instead: "Day 12: Mobility flow".
 *
 * `dayIndex` is a weekday offset (0 = the program's first day of the week),
 * not an ordinal, so "Day 5" here would contradict the program page, which
 * numbers a 3-day week "Day 1–3". The surfaces that use this label already
 * show the calendar date, so the day is left out rather than mislabelled.
 */
export function formatDayLabel(
  workout?: {
    dayIndex?: number | null;
    weekIndex?: number | null;
    name?: string | null;
    videoUrl?: string | null;
    program?: { contentFormat?: string | null } | null;
  } | null
): string {
  if (!workout) return "Workout Session";
  if (
    isVideoWorkout(workout) &&
    isFollowAlongProgram(workout.program) &&
    workout.weekIndex != null &&
    workout.dayIndex != null
  ) {
    return `Day ${dayNumberFromIndices(workout.weekIndex, workout.dayIndex)}: ${workout.name || "Workout Session"}`;
  }
  const prefix = workout.weekIndex != null ? `Week ${workout.weekIndex + 1}: ` : "";
  return `${prefix}${workout.name || "Workout Session"}`;
}

/**
 * "~40 min • 10 exercises" — drops the duration when the workout has no estimate.
 * Pass the workout's video fields and a follow-along video day reads
 * "Follow-along · 15 min" instead of "0 exercises".
 */
export function formatWorkoutMetaLine(
  estimatedMinutes: number | null | undefined,
  exerciseCount: number,
  video?: { videoUrl?: string | null; videoDurationSec?: number | null } | null
): string {
  if (isVideoWorkout(video)) return formatFollowAlongMetaLine(video?.videoDurationSec);
  const exercisePart = `${exerciseCount} ${exerciseCount === 1 ? "exercise" : "exercises"}`;
  if (estimatedMinutes == null) return exercisePart;
  return `~${estimatedMinutes} min • ${exercisePart}`;
}

/** Total exercises across every block of a workout. */
export function countExercises(
  workout?: { blocks: { exercises: { id: string }[] }[] } | null
): number {
  if (!workout) return 0;
  return workout.blocks.reduce((n, b) => n + b.exercises.length, 0);
}
