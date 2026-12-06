"use client";

import { useMemo, useState } from "react";
import { addDays, format, isToday } from "date-fns";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ChevronLeft, ChevronRight, Clock, Info, Moon } from "lucide-react";
import { cn } from "@/lib/utils";
import { toLocalCalendarDate } from "@/lib/utils/calendar-date";
import { groupSessionsByWeek } from "@/lib/utils/schedule-weeks";
import { hasStartableContent } from "@/lib/utils/session-picker";
import { ROLE_CLASSES, statusRole } from "@/lib/ui/status";
import {
  castSession,
  STATUS_CONFIG,
  ReadOnlyPanel,
  formatWorkoutContentLabel,
  type SessionData,
} from "./schedule-shared";
import { formatShortDate } from "@/lib/utils/dates";

interface Props {
  rawSessions: Record<string, unknown>[];
  /** The viewer owns these sessions: a day's dialog links straight into the workout. */
  canStart?: boolean;
}

export function ClientProgramScheduleView({ rawSessions, canStart = false }: Props) {
  const sessions = useMemo(() => rawSessions.map(castSession), [rawSessions]);
  const { weeks, defaultWeekIndex, weekStartDates } = useMemo(
    () => groupSessionsByWeek(sessions, new Date()),
    [sessions]
  );

  const [weekIndex, setWeekIndex] = useState(defaultWeekIndex);
  const [selectedSession, setSelectedSession] = useState<SessionData | null>(null);

  if (weeks.length === 0) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-info-border bg-info-soft p-3 text-body text-info-foreground">
        <Info className="size-4 mt-0.5 shrink-0 text-info-foreground" />
        <span>No workouts have been scheduled for this program yet.</span>
      </div>
    );
  }

  const clampedIndex = Math.max(0, Math.min(weekIndex, weeks.length - 1));
  const currentWeek = weeks[clampedIndex];
  const weekStart = weekStartDates[clampedIndex];
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const sessionsByDay = new Map<string, SessionData>();
  for (const session of currentWeek) {
    sessionsByDay.set(format(toLocalCalendarDate(session.scheduledDate), "yyyy-MM-dd"), session);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-xl bg-card px-3 py-2 shadow-xs ring-1 ring-border">
        <button
          onClick={() => setWeekIndex((i) => Math.max(0, i - 1))}
          disabled={clampedIndex === 0}
          aria-label="Previous week"
          className="flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:opacity-30 disabled:pointer-events-none sm:size-8"
        >
          <ChevronLeft className="size-4" />
        </button>
        <div className="text-center">
          <h2 className="text-label text-foreground sm:text-heading">
            Week {clampedIndex + 1} of {weeks.length}
          </h2>
          <p className="text-caption">
            {formatShortDate(weekStart)} – {formatShortDate(addDays(weekStart, 6))}
          </p>
        </div>
        <button
          onClick={() => setWeekIndex((i) => Math.min(weeks.length - 1, i + 1))}
          disabled={clampedIndex === weeks.length - 1}
          aria-label="Next week"
          className="flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:opacity-30 disabled:pointer-events-none sm:size-8"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      {/* Mobile: vertical day-by-day agenda list */}
      <div className="flex flex-col gap-2 sm:hidden">
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const session = sessionsByDay.get(key);
          const statusCfg = session ? STATUS_CONFIG[session.status] ?? STATUS_CONFIG.SCHEDULED : null;
          const dotClass = session ? ROLE_CLASSES[statusRole(session.status)].dot : null;
          const today = isToday(day);

          return (
            <div
              key={key}
              className={cn(
                "flex items-stretch gap-3 rounded-lg border bg-card p-2.5",
                today ? "border-primary/50 ring-1 ring-primary/30" : "border-border"
              )}
            >
              <div className="flex w-12 shrink-0 flex-col items-center justify-center rounded-md bg-muted/40 py-1.5">
                <span className={cn("text-caption font-semibold uppercase tracking-wide", today ? "text-primary" : "text-muted-foreground")}>
                  {format(day, "EEE")}
                </span>
                <span className={cn("text-base font-bold", today ? "text-primary" : "text-foreground")}>
                  {format(day, "d")}
                </span>
              </div>

              {session ? (
                <button
                  onClick={() => setSelectedSession(session)}
                  className="flex flex-1 items-center gap-2 rounded-md border border-border bg-muted/30 p-2 text-left transition-colors hover:border-foreground/30 hover:bg-muted/50"
                >
                  <span className={cn("size-2 shrink-0 rounded-full", dotClass)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold leading-snug text-foreground">
                      {session.workout.name}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-muted-foreground">
                      {session.workout.estimatedMinutes && (
                        <span className="flex items-center gap-1">
                          <Clock className="size-2.5" />
                          ~{session.workout.estimatedMinutes} min
                        </span>
                      )}
                      <span>
                        {formatWorkoutContentLabel(session.workout)}
                      </span>
                      <span className="font-medium">{statusCfg!.label}</span>
                    </div>
                  </div>
                </button>
              ) : (
                <div className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-dashed border-border text-muted-foreground">
                  <Moon className="size-3.5" />
                  <span className="text-xs">Rest day</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop/tablet: 7-column week grid */}
      <div className="hidden overflow-x-auto pb-1 sm:block">
        <div className="grid min-w-[700px] grid-cols-7 gap-2">
          {days.map((day) => {
            const key = format(day, "yyyy-MM-dd");
            const session = sessionsByDay.get(key);
            const statusCfg = session ? STATUS_CONFIG[session.status] ?? STATUS_CONFIG.SCHEDULED : null;
            const dotClass = session ? ROLE_CLASSES[statusRole(session.status)].dot : null;
            const today = isToday(day);

            return (
              <div
                key={key}
                className={cn(
                  "flex min-h-40 flex-col rounded-lg border bg-card p-2",
                  today ? "border-primary/50 ring-1 ring-primary/30" : "border-border"
                )}
              >
                <div className="mb-1.5 flex items-baseline justify-between px-0.5">
                  <span className={cn("text-caption font-semibold uppercase tracking-wide", today ? "text-primary" : "text-muted-foreground")}>
                    {format(day, "EEE")}
                  </span>
                  <span className={cn("text-xs font-medium", today ? "text-primary" : "text-muted-foreground")}>
                    {format(day, "d")}
                  </span>
                </div>

                {session ? (
                  <button
                    onClick={() => setSelectedSession(session)}
                    className="flex flex-1 flex-col items-start gap-1.5 rounded-md border border-border bg-muted/30 p-2 text-left transition-colors hover:border-foreground/30 hover:bg-muted/50"
                  >
                    <span className={cn("size-2 shrink-0 rounded-full", dotClass)} />
                    <p className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
                      {session.workout.name}
                    </p>
                    <div className="mt-auto flex flex-col gap-0.5 text-caption text-muted-foreground">
                      {session.workout.estimatedMinutes && (
                        <span className="flex items-center gap-1">
                          <Clock className="size-2.5" />
                          ~{session.workout.estimatedMinutes} min
                        </span>
                      )}
                      <span>
                        {formatWorkoutContentLabel(session.workout)}
                      </span>
                      <span className="font-medium">{statusCfg!.label}</span>
                    </div>
                  </button>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-muted-foreground">
                    <Moon className="size-3.5" />
                    <span className="text-caption">Rest day</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <Dialog
        open={selectedSession !== null}
        onOpenChange={(open) => { if (!open) setSelectedSession(null); }}
      >
        <DialogContent className="sm:max-w-lg max-h-[85dvh] p-0 flex flex-col overflow-hidden gap-0">
          {selectedSession && (
            <ReadOnlyPanel
              workout={selectedSession.workout}
              status={selectedSession.status}
              action={
                // An empty day (no exercises, no video) has nothing to start.
                canStart && (selectedSession.status === "COMPLETED" || hasStartableContent(selectedSession.workout))
                  ? {
                      href: `/sessions/${selectedSession.id}`,
                      label:
                        selectedSession.status === "COMPLETED"
                          ? "View workout"
                          : selectedSession.status === "IN_PROGRESS"
                          ? "Resume workout"
                          : "Start workout",
                    }
                  : undefined
              }
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
