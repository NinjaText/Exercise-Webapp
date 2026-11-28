"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { WorkoutSessionTracker, isSessionStartable, isEarlyStart } from "./workout-session-tracker";
import { WorkoutChecklistTracker } from "./workout-checklist-tracker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatCard } from "@/components/shared/stat-card";
import {
  ClipboardList,
  Zap,
  ChevronRight,
  Dumbbell,
  CheckCircle2,
  Gauge,
  SkipForward,
  Timer,
  type LucideIcon,
} from "lucide-react";
import type { SetLogEntry, SetLogCache } from "./types";
import { aggregateProgramEquipment } from "@/lib/utils/program-equipment";
import { canonicalEquipmentList } from "@/lib/utils/equipment-vocabulary";
import { formatDate } from "@/lib/utils/formatting";
import { toLocalCalendarDate, toUtcCalendarDate } from "@/lib/utils/calendar-date";
import { isSkippedSetLog } from "@/lib/utils/exercise-log-status";
import { rescheduleSessionAction } from "@/actions/session-actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { WORKOUT_STATE } from "./workout-tokens";
import { WorkoutExercisePreview, type PreviewBlock } from "./workout-exercise-preview";

type Mode = "pick" | "checklist" | "session";

interface Props {
  // The raw Prisma include from the session page; each tracker narrows it to
  // its own WorkoutSessionV2 shape.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: any;
  initialMode?: "checklist" | "session";
}

function isCircuitBlock(type: string) {
  const t = type.toUpperCase();
  return t === "CIRCUIT" || t === "SUPERSET" || t === "WARMUP" || t === "COOLDOWN";
}

export function WorkoutModeWrapper({ session, initialMode }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("pick");
  const [pendingMode, setPendingMode] = useState<Exclude<Mode, "pick"> | null>(null);
  const [showEarlyStartConfirm, setShowEarlyStartConfirm] = useState(false);
  const isCompleted = session.status === "COMPLETED";

  function enterMode(next: Exclude<Mode, "pick">) {
    if (isSessionStartable(session.status) && isEarlyStart(session.scheduledDate)) {
      setPendingMode(next);
      setShowEarlyStartConfirm(true);
    } else {
      setMode(next);
    }
  }

  // "Start it today instead?" means exactly that: the session moves to today
  // so the calendar and week strip show the workout on the day it was done.
  async function startToday() {
    setShowEarlyStartConfirm(false);
    const next = pendingMode;
    const result = await rescheduleSessionAction(session.id, toUtcCalendarDate(new Date()).toISOString());
    if (!result.success) {
      toast.error("Couldn't move this workout to today — it will stay on its scheduled date.");
    } else {
      router.refresh();
    }
    if (next) setMode(next);
  }

  useEffect(() => {
    if (initialMode && !isCompleted) enterMode(initialMode);
    // Intentionally runs once on mount only — initialMode is a fixed prop for this component's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cache of set-level logs accumulated across both modes this session.
  // blockExerciseId -> setIndex -> entry
  const [setLogCache, setSetLogCache] = useState<SetLogCache>(() => {
    const cache: SetLogCache = {};
    for (const log of session.exerciseLogs ?? []) {
      for (const sl of log.setLogs ?? []) {
        if (!cache[log.blockExerciseId]) cache[log.blockExerciseId] = {};
        cache[log.blockExerciseId][sl.setIndex] = {
          actualReps: sl.actualReps ?? undefined,
          actualWeight: sl.actualWeight ?? undefined,
          actualDuration: sl.actualDuration ?? undefined,
          actualDistance: sl.actualDistance ?? undefined,
          actualRPE: sl.actualRPE ?? undefined,
          completed: true,
          skipped: isSkippedSetLog(sl),
        };
      }
    }
    return cache;
  });

  // Number of prescribed sets per blockExerciseId (used to derive completion).
  const setCountMap = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const block of session.workout?.blocks ?? []) {
      const circuit = isCircuitBlock(block.type);
      for (const ex of block.exercises ?? []) {
        map[ex.id] = circuit ? Math.max(1, block.rounds ?? 1) : (ex.sets?.length ?? 0);
      }
    }
    return map;
  }, [session.workout?.blocks]);

  // Derive the fully-completed and the skipped blockExerciseIds from the
  // cache. Same rule as lib/utils/exercise-log-status.ts: done needs real
  // work on every prescribed set; a skip on any set makes the exercise
  // "skipped" once all its sets are resolved — never "done".
  const { sharedCompleted, sharedSkipped } = useMemo(() => {
    const completed = new Set<string>();
    const skipped = new Set<string>();
    // An explicit COMPLETED status (checklist tick) wins over its set logs.
    for (const log of session.exerciseLogs ?? []) {
      if (log.status === "COMPLETED") completed.add(log.blockExerciseId);
    }
    for (const [id, sets] of Object.entries(setLogCache)) {
      if (completed.has(id)) continue;
      const total = setCountMap[id] ?? 0;
      if (total === 0) continue;
      const indexes = Array.from({ length: total }, (_, i) => i);
      const allResolved = indexes.every((i) => sets[i]?.completed);
      if (!allResolved) continue;
      if (indexes.some((i) => sets[i]?.skipped)) skipped.add(id);
      else completed.add(id);
    }
    for (const log of session.exerciseLogs ?? []) {
      if (log.status === "SKIPPED" && !completed.has(log.blockExerciseId)) skipped.add(log.blockExerciseId);
    }
    return { sharedCompleted: completed, sharedSkipped: skipped };
  }, [session.exerciseLogs, setLogCache, setCountMap]);

  function handleSetLogged(
    blockExerciseId: string,
    setIndex: number,
    data: SetLogEntry
  ) {
    setSetLogCache((prev) => ({
      ...prev,
      [blockExerciseId]: { ...(prev[blockExerciseId] ?? {}), [setIndex]: data },
    }));
  }

  const equipment = useMemo(
    () => canonicalEquipmentList(aggregateProgramEquipment(session.workout ? [session.workout] : [])),
    [session.workout]
  );

  const blocks: PreviewBlock[] = session.workout?.blocks ?? [];
  const totalExercises = blocks.reduce(
    (n, b) => n + (b.exercises?.length ?? 0),
    0
  );

  // ── Completed session ────────────────────────────────────────────────────
  // A finished workout is a record, not an invitation: no mode picker, no
  // Start — re-running it used to overwrite completedAt and inflate minutes.
  if (isCompleted) {
    const durationMinutes: number | null =
      session.durationMinutes ??
      (session.startedAt && session.completedAt
        ? Math.round((new Date(session.completedAt).getTime() - new Date(session.startedAt).getTime()) / 60000)
        : null);
    return (
      <div className="flex w-full flex-col gap-4">
        <Card>
          <CardContent className="flex flex-col gap-4 px-4 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={`${WORKOUT_STATE.completed.soft} ${WORKOUT_STATE.completed.text} ${WORKOUT_STATE.completed.border} border`}>
                <CheckCircle2 className="mr-1 size-3" aria-hidden /> Completed
              </Badge>
              {session.completedAt && (
                <span className="text-caption">
                  Completed on {formatDate(new Date(session.completedAt))}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard size="compact" label="Exercises done" value={`${sharedCompleted.size}/${totalExercises}`} icon={Dumbbell} role="success" />
              <StatCard size="compact" label="Skipped" value={sharedSkipped.size} icon={SkipForward} role={sharedSkipped.size > 0 ? "warning" : "neutral"} />
              <StatCard size="compact" label="Duration" value={durationMinutes != null ? `${durationMinutes} min` : "—"} icon={Timer} />
              <StatCard size="compact" label="RPE" value={session.overallRPE ?? "—"} icon={Gauge} />
            </div>
            {session.overallNotes && (
              <p className="whitespace-pre-wrap text-body text-muted-foreground">{session.overallNotes}</p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="outline" asChild>
                <Link href="/dashboard">Back to dashboard</Link>
              </Button>
              <Button variant="ghost" asChild>
                <Link href="/calendar">
                  My calendar <ChevronRight className="size-4" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
        {blocks.length > 0 && (
          <Card>
            <CardContent className="flex flex-col gap-2 px-4 sm:px-5">
              <p className="text-label text-muted-foreground">What this workout covered</p>
              <WorkoutExercisePreview blocks={blocks} />
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // ── Empty day ──────────────────────────────────────────────────────────────
  // A day saved without exercises has nothing to start or log.
  if (totalExercises === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 px-4 py-8 text-center sm:px-5">
          <p className="text-title text-foreground">No exercises on this day</p>
          <p className="max-w-md text-body text-muted-foreground">
            There&apos;s nothing to log for this workout yet. Enjoy the rest day, or check your calendar for your next session.
          </p>
          <Button variant="outline" asChild>
            <Link href="/calendar">
              My calendar <ChevronRight className="size-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (mode === "checklist") {
    return (
      <WorkoutChecklistTracker
        session={session}
        onSwitchMode={() => setMode("session")}
        additionalCompleted={sharedCompleted}
        additionalSkipped={sharedSkipped}
        setLogCache={setLogCache}
        onSetLogged={handleSetLogged}
      />
    );
  }

  if (mode === "session") {
    return (
      <WorkoutSessionTracker
        session={session}
        onSwitchMode={() => setMode("checklist")}
        additionalCompleted={sharedCompleted}
        additionalSkipped={sharedSkipped}
        setLogCache={setLogCache}
        onSetLogged={handleSetLogged}
      />
    );
  }

  // ── Mode picker ──────────────────────────────────────────────────────────
  const isReturning = session.status === "IN_PROGRESS";
  const alreadyDone = sharedCompleted.size;
  const alreadySkipped = sharedSkipped.size;

  return (
    <div className="flex w-full flex-col gap-6">
      {/* The page header already names the workout; this summary answers
          "what am I in for" before the client picks how to train. */}
      <Card>
        <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
          {isReturning && (
            <Badge variant="outline" className="w-fit">
              {alreadyDone > 0 || alreadySkipped > 0
                ? `${alreadyDone} of ${totalExercises} done${alreadySkipped > 0 ? ` · ${alreadySkipped} skipped` : ""} — continuing`
                : "In Progress"}
            </Badge>
          )}
          <p className="text-heading text-foreground">
            {totalExercises} exercises
            {blocks.length > 1 && (
              <span className="font-normal text-muted-foreground"> · {blocks.length} blocks</span>
            )}
          </p>
          {equipment.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Dumbbell className="size-3.5 text-muted-foreground" aria-hidden />
              {equipment.map((item) => (
                <Badge key={item} variant="secondary">
                  {item}
                </Badge>
              ))}
            </div>
          )}
          {blocks.length > 0 && (
            <div className="mt-1 flex flex-col gap-2">
              <p className="text-caption">Tap an exercise to see the demo and instructions.</p>
              <WorkoutExercisePreview blocks={blocks} />
            </div>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="workout-mode-heading" className="flex flex-col gap-3">
        <h2 id="workout-mode-heading" className="text-heading text-foreground">
          {isReturning ? "Pick up where you left off" : "Choose how to train"}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <ModeOption
            onClick={() => enterMode("checklist")}
            icon={ClipboardList}
            tone={WORKOUT_STATE.completed}
            title="Quick Checklist"
            description="Check off exercises as you go. Great for gym sessions."
            actionLabel={isReturning ? "Resume" : "Start"}
          />
          <ModeOption
            onClick={() => enterMode("session")}
            icon={Zap}
            tone={WORKOUT_STATE.current}
            title="Guided Workout"
            description="Guided step-by-step with timers and set logging."
            actionLabel={isReturning ? "Resume" : "Start"}
          />
        </div>
      </section>

      <ConfirmDialog
        open={showEarlyStartConfirm}
        onOpenChange={setShowEarlyStartConfirm}
        title="Start early?"
        description={`This workout is scheduled for ${formatDate(toLocalCalendarDate(session.scheduledDate))}. Start it today instead? It will move to today on your calendar.`}
        confirmLabel="Start Today"
        cancelLabel="Cancel"
        onConfirm={() => void startToday()}
      />
    </div>
  );
}

/**
 * One mode choice: a full-width card on phones (comfortably over the 44px
 * target), side by side from `sm`. Calm hover — border and shadow only.
 */
function ModeOption({
  onClick,
  icon: Icon,
  tone,
  title,
  description,
  actionLabel,
}: {
  onClick: () => void;
  icon: LucideIcon;
  tone: { soft: string; text: string };
  title: string;
  description: string;
  actionLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-4 rounded-xl border border-border bg-surface p-4 text-left shadow-xs outline-none transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:flex-col sm:items-start sm:gap-3 sm:p-5"
    >
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${tone.soft}`}>
        <Icon className={`size-5 ${tone.text}`} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-heading text-foreground">{title}</span>
        <span className="text-caption">{description}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none sm:hidden"
        aria-hidden
      />
      <span className={`hidden items-center gap-1 text-label sm:flex ${tone.text}`}>
        {actionLabel} <ChevronRight className="size-3.5" aria-hidden />
      </span>
    </button>
  );
}
