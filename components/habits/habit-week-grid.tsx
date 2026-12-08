"use client";

import { cn } from "@/lib/utils";
import { toUtcCalendarDate } from "@/lib/utils/calendar-date";

interface DayLog {
  date: Date | string;
  completed: boolean;
}

interface HabitWeekGridProps {
  logs: DayLog[];
  /**
   * The viewer's local "today" as a UTC-anchored day. Pages pass it from the
   * server (getViewerToday) so server and client render the same week; when
   * omitted the browser's own calendar day is used.
   */
  today?: Date | string;
}

const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

/** Returns midnight UTC for a given UTC-anchored date-like value. */
function toDateOnly(d: Date | string): Date {
  const src = typeof d === "string" ? new Date(d) : d;
  return new Date(Date.UTC(src.getUTCFullYear(), src.getUTCMonth(), src.getUTCDate()));
}

/** Returns the Monday of the week containing `d` (UTC). */
function getWeekMonday(d: Date): Date {
  const day = d.getUTCDay(); // 0 = Sun
  const diff = (day + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diff));
}

/**
 * Renders a compact Mon–Sun dot row for the current week.
 *
 * - Filled primary-colored dot = completed
 * - Outlined dot = past day, not completed
 * - Muted grey dot = future day (no data yet)
 *
 * Habit days are UTC-anchored calendar days; "today" is the client's LOCAL
 * day in that convention (never the raw UTC clock, which highlighted
 * yesterday for anyone east of UTC after midnight).
 */
export function HabitWeekGrid({ logs, today: todayProp }: HabitWeekGridProps) {
  const today = todayProp ? toDateOnly(todayProp) : toUtcCalendarDate(new Date());
  const monday = getWeekMonday(today);

  // Build a set of completed timestamps for O(1) lookup
  const completedDays = new Set(
    logs
      .filter((l) => l.completed)
      .map((l) => toDateOnly(l.date).getTime())
  );

  return (
    <div className="flex items-center gap-1.5" aria-label="This week's habit completion">
      {DAY_LABELS.map((label, index) => {
        const dayDate = new Date(monday.getTime() + index * 24 * 60 * 60 * 1000);
        const isFuture   = dayDate.getTime() > today.getTime();
        const isDone     = completedDays.has(dayDate.getTime());
        const isToday    = dayDate.getTime() === today.getTime();

        return (
          <div key={index} className="flex w-3.5 flex-col items-center gap-1">
            {/* Dot */}
            <div
              className={cn(
                "size-2.5 rounded-full transition-colors",
                isDone
                  ? "bg-success"
                  : isFuture
                  ? "bg-muted-foreground/20"
                  : "border border-muted-foreground/40 bg-transparent"
              )}
              aria-label={`${label}: ${isDone ? "done" : isFuture ? "upcoming" : "missed"}`}
            />
            {/* Day label */}
            <span
              className={cn(
                "text-caption font-medium leading-none",
                isToday ? "text-primary" : "text-muted-foreground/60"
              )}
            >
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
