"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionCard } from "@/components/shared/section-card";
import {
  Pencil,
  Copy,
  UserPlus,
  ChevronDown,
  ChevronRight,
  Play,
  Dumbbell,
  Download,
  Printer,
  Tag,
  Mic,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { duplicateProgramAction } from "@/actions/program-actions";
import { startOnDemandWorkoutAction } from "@/actions/session-v2-actions";
import { ProgramActionsMenu } from "@/components/admin/program-actions-menu";
import { AssignProgramDialog } from "@/components/programs/assign-program-dialog";
import { SellProgramDialog } from "@/components/programs/sell-program-dialog";
import { ProgramScheduleView } from "@/components/programs/program-schedule-view";
import { ClientProgramScheduleView } from "@/components/programs/client-program-schedule-view";
import { UniversalVideoPlayer } from "@/components/exercises/universal-video-player";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toLocalCalendarDate, toUtcCalendarDate } from "@/lib/utils/calendar-date";
import { aggregateProgramEquipment } from "@/lib/utils/program-equipment";
import { canonicalEquipmentList } from "@/lib/utils/equipment-vocabulary";
import { clientProgramName } from "@/lib/utils/program-name";
import { humanizeTrainingPhases } from "@/lib/utils/training-phase";
import { pickStartableSessionWithContext } from "@/lib/utils/session-picker";
import { VoiceMemoRecorder } from "@/components/voice-memo/VoiceMemoRecorder";
import { VoiceMemoPlayer } from "@/components/voice-memo/VoiceMemoPlayer";
import { getWorkoutVoiceMemos } from "@/actions/voice-memo-actions";
import type { VoiceMemoData } from "@/actions/voice-memo-actions";
import { cn } from "@/lib/utils";
import { getProgramSchedulingType } from "@/lib/utils/program-scheduling";
import {
  isFollowAlongProgram,
  isVideoWorkout,
  dayNumberFromIndices,
  formatDuration,
} from "@/lib/utils/follow-along";
import { pluralize, formatDifficulty, formatBlockType } from "@/lib/utils/formatting";
import { formatDate, formatWeekdayDate, formatShortDate } from "@/lib/utils/dates";


interface ProgramDetailViewProps {
  program: Record<string, unknown>;
  isTrainer: boolean;
  clients: { id: string; firstName: string; lastName: string }[];
  sessions: Record<string, unknown>[];
  showAssignDialog?: boolean;
  /** Pre-selects a client in the assign dialog, e.g. when arriving from that client's profile. */
  initialAssignClientId?: string;
  trainerName?: string;
  adminMode?: boolean;
  editHref?: string;
  initialWorkoutId?: string;
  /** The viewer's calendar day (UTC-anchored, from getViewerToday) — picks "Up next" vs "Catch up". */
  viewerToday?: Date;
  // startDate is optional because an on-demand Resource has no schedule —
  // the action resolves the program's type and enforces the requirement.
  assignAction?: (input: {
    programId: string;
    clientId: string;
    startDate?: string | null;
  }) => Promise<{ success: boolean; error?: string; data?: unknown }>;
}

export function ProgramDetailView({
  program,
  isTrainer,
  clients,
  sessions,
  showAssignDialog = false,
  initialAssignClientId,
  trainerName: trainerNameProp,
  adminMode = false,
  editHref,
  viewerToday,
  initialWorkoutId,
  assignAction,
}: ProgramDetailViewProps) {
  const router = useRouter();
  const [assignOpen, setAssignOpen] = useState(showAssignDialog);
  const [sellOpen, setSellOpen] = useState(false);
  const [detailExercise, setDetailExercise] = useState<Record<string, unknown> | null>(null);
  const [startingWorkoutId, setStartingWorkoutId] = useState<string | null>(null);
  const workouts = (program.workouts as Record<string, unknown>[]) || [];
  const isResource = getProgramSchedulingType(program) === "ON_DEMAND";
  // Follow-along days are numbered across the whole run ("Day 12"), not per week.
  const isFollowAlong = isFollowAlongProgram(program as { contentFormat?: string | null });

  const trainerData = program.trainer as { firstName?: string; lastName?: string } | null;
  const trainerName = trainerNameProp ?? (trainerData ? `${trainerData.firstName ?? ""} ${trainerData.lastName ?? ""}`.trim() : "Trainer");
  const [expandedWorkouts, setExpandedWorkouts] = useState<Set<string>>(
    new Set(initialWorkoutId ? [initialWorkoutId] : [])
  );
  const [highlightedWorkoutId, setHighlightedWorkoutId] = useState<string | null>(
    initialWorkoutId ?? null
  );

  function summarizeSets(sets: Record<string, unknown>[]): string {
    if (sets.length === 0) return "";
    const first = sets[0];
    const allSame = sets.every(
      (s) =>
        s.targetReps === first.targetReps &&
        s.targetWeight === first.targetWeight &&
        s.targetDuration === first.targetDuration &&
        s.targetRPE === first.targetRPE &&
        s.setType === first.setType
    );
    const count = allSame ? sets.length : 1;
    const base = allSame ? first : sets[0];
    const prefix = (base.setType as string) !== "NORMAL" ? `${base.setType as string} ` : "";
    const reps = (base.targetReps as number) ? `${base.targetReps as number} reps` : "";
    const weight = (base.targetWeight as number) ? ` @ ${base.targetWeight as number}lb` : "";
    const dur = (base.targetDuration as number)
      ? ` ${base.targetDuration as number}${(base.targetDurationUnit as string) === "MIN" ? "min" : "s"}`
      : "";
    const rpe = (base.targetRPE as number) ? ` RPE ${base.targetRPE as number}` : "";
    const detail = `${prefix}${reps}${weight}${dur}${rpe}`.trim();
    if (allSame && sets.length > 1) return `${count} × ${detail}`;
    if (sets.length === 1) return detail;
    return sets
      .map((s) => {
        const p = (s.setType as string) !== "NORMAL" ? `${s.setType as string} ` : "";
        const r = (s.targetReps as number) ? `${s.targetReps as number} reps` : "";
        const w = (s.targetWeight as number) ? ` @ ${s.targetWeight as number}lb` : "";
        const d = (s.targetDuration as number)
          ? ` ${s.targetDuration as number}${(s.targetDurationUnit as string) === "MIN" ? "min" : "s"}`
          : "";
        return `${p}${r}${w}${d}`.trim();
      })
      .join(" | ");
  }

  function toggleWorkout(id: string) {
    setExpandedWorkouts((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(() => {
    if (initialWorkoutId) {
      const target = workouts.find((w) => (w.id as string) === initialWorkoutId);
      if (target) return new Set([(target.weekIndex as number) ?? 0]);
    }
    return new Set([0]);
  });

  function toggleWeek(week: number) {
    setExpandedWeeks((prev) => {
      const next = new Set(prev);
      next.has(week) ? next.delete(week) : next.add(week);
      return next;
    });
  }

  const weekGroups = workouts.reduce<Record<number, typeof workouts>>((acc, w) => {
    const week = (w.weekIndex as number) ?? 0;
    if (!acc[week]) acc[week] = [];
    acc[week].push(w);
    return acc;
  }, {});
  const weekNumbers = Object.keys(weekGroups).map(Number).sort((a, b) => a - b);

  useEffect(() => {
    if (!initialWorkoutId) return;
    // Delay so this runs after Next.js' own post-navigation scroll reset,
    // which otherwise races this scroll and wins.
    const scrollTimer = setTimeout(() => {
      document
        .getElementById(`workout-${initialWorkoutId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);
    const timer = setTimeout(() => setHighlightedWorkoutId(null), 3000);
    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialWorkoutId]);

  const client = program.client as Record<string, string> | null;
  const clientId = program.clientId as string | null;
  // Use the trainer-curated program equipment list when available;
  // fall back to auto-detecting from exercises if the list is empty.
  // Canonical labels either way: exercise equipment is free text ("mat" vs
  // "Yoga Mat", "wall (for balance)" vs "Wall"), and "(optional)" items drop out.
  const savedEquipment = (program.equipmentRequired as string[] | undefined) ?? [];
  const equipmentNeeded = canonicalEquipmentList(
    savedEquipment.length > 0 ? savedEquipment : aggregateProgramEquipment(workouts)
  );
  // Clients never see the trainer's "(Copy)" bookkeeping on an assigned program.
  const displayName = isTrainer || adminMode ? (program.name as string) : clientProgramName(program.name as string);
  const displayDescription = humanizeTrainingPhases(program.description as string | undefined);
  const durationWeeks = program.durationWeeks as number | null | undefined;
  const daysPerWeek = program.daysPerWeek as number | null | undefined;
  const level = program.level as string | null | undefined;
  // Clients (coached or self-serve members alike) start from here, using the
  // same rule as the dashboard's "Up next" (lib/utils/session-picker.ts): a
  // still-open past day is a catch-up; a Missed one lives in the Schedule tab.
  const canStartSessions = !isTrainer && !isResource;
  const startablePick = canStartSessions
    ? pickStartableSessionWithContext(sessions, viewerToday ?? toUtcCalendarDate(new Date()))
    : null;
  const startableSession = startablePick?.session ?? null;

  const [voiceMemoWorkout, setVoiceMemoWorkout] = useState<{ id: string; name: string } | null>(null);
  const [trainerMemo, setTrainerMemo] = useState<VoiceMemoData | null>(null);
  const [memoLoading, setMemoLoading] = useState(false);

  async function handleStartResourceWorkout(workoutId: string) {
    if (!isResource || isTrainer || startingWorkoutId) return;
    setStartingWorkoutId(workoutId);
    try {
      const result = await startOnDemandWorkoutAction(workoutId);
      if (result.success) {
        router.push(`/sessions/${result.data.id}`);
        return;
      }
      toast.error(result.error);
    } catch {
      toast.error("Couldn't start this resource — try again");
    } finally {
      setStartingWorkoutId(null);
    }
  }

  useEffect(() => {
    if (!voiceMemoWorkout) return;
    setMemoLoading(true);
    setTrainerMemo(null);
    getWorkoutVoiceMemos(voiceMemoWorkout.id).then((result) => {
      if (result.success && result.data) setTrainerMemo(result.data.trainer);
      setMemoLoading(false);
    });
  }, [voiceMemoWorkout?.id]);

  async function handleDownloadPdf() {
    const res = await fetch(`/api/programs/${program.id as string}/pdf`);
    if (!res.ok) { toast.error("Failed to generate PDF"); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(program.name as string).replace(/[^a-z0-9]/gi, "_").toLowerCase()}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDuplicate() {
    const r = await duplicateProgramAction(program.id as string);
    if (r.success) {
      toast.success("Duplicated");
      router.refresh();
    } else toast.error(r.error);
  }

  const pdfUrl = `/api/programs/${program.id as string}/pdf`;

  const shareOverflow = [
    { label: "Duplicate", icon: Copy, onSelect: handleDuplicate },
    // Any of the trainer's own programs with no client is a reusable template.
    ...(!clientId && !adminMode && !program.isGlobal
      ? [{ label: "Sell this program", icon: Tag, onSelect: () => setSellOpen(true) }]
      : []),
    { label: "Download PDF", icon: Download, onSelect: () => void handleDownloadPdf() },
    { label: "Print", icon: Printer, onSelect: () => window.open(pdfUrl) },
  ];

  const editButton = (
    <Button variant="outline" asChild>
      <Link href={editHref ?? `/programs/${program.id}/edit`}>
        <Pencil className="size-4" /> Edit
      </Link>
    </Button>
  );

  const primaryEditButton = (
    <Button asChild>
      <Link href={editHref ?? `/programs/${program.id}/edit`}>
        <Pencil className="size-4" /> Edit
      </Link>
    </Button>
  );

  const assignIsPrimary = (isTrainer || adminMode) && !clientId;

  return (
    <>
      <Tabs defaultValue="overview" className="gap-6">
        <PageHeader
          breadcrumb={
            adminMode
              ? [
                  { label: "Admin", href: "/admin" },
                  { label: "All Programs", href: "/admin/programs" },
                  { label: program.name as string },
                ]
              : [
                  { label: isTrainer ? "Programs" : "My Programs", href: "/programs" },
                  { label: displayName },
                ]
          }
          back={adminMode ? { label: "Back to programs", href: "/admin/programs" } : undefined}
          title={displayName}
          description={displayDescription}
          primaryAction={
            !isTrainer && !adminMode
              ? undefined
              : assignIsPrimary
                ? (
                  <Button onClick={() => setAssignOpen(true)}>
                    <UserPlus className="size-4" /> Assign
                  </Button>
                )
                : primaryEditButton
          }
          secondaryActions={
            isTrainer
              ? (assignIsPrimary ? editButton : undefined)
              : adminMode
                ? (
                  <>
                    {assignIsPrimary && editButton}
                    <ProgramActionsMenu
                      programId={program.id as string}
                      programName={(program.name as string) ?? "this program"}
                      isPublic={program.isPublic as boolean | undefined}
                      redirectTo="/admin/programs"
                    />
                  </>
                )
                : undefined
          }
          overflow={isTrainer ? shareOverflow : undefined}
          meta={
            <>
              <StatusBadge status={program.status as string} size="sm" />
              {!isResource && !!durationWeeks && (
                <span>
                  {pluralize(durationWeeks, "week")}
                  {!!daysPerWeek && ` · ${pluralize(daysPerWeek, "day")}/week`}
                </span>
              )}
              {!!level && <span>{formatDifficulty(level)}</span>}
              {/* A client doesn't need to be told the program is assigned to them. */}
              {client && (isTrainer || adminMode) && (
                <span>
                  Assigned to {client.firstName} {client.lastName}
                </span>
              )}
              {!!program.startDate && (
                <span>
                  Starts {formatDate(toLocalCalendarDate(program.startDate as string))}
                </span>
              )}
              {adminMode && trainerName && <span>Owned by {trainerName}</span>}
            </>
          }
          // A resource has no dates, so it has no schedule to show — and a lone
          // Overview tab would be noise, so the tab bar goes with it.
          tabs={
            isResource ? undefined : (
              <TabsList variant="line">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="schedule">Schedule</TabsTrigger>
              </TabsList>
            )
          }
        />

        {startableSession && (
          <div className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-xs ring-1 ring-border sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="min-w-0">
              <p className="text-caption">
                {startablePick?.overdue
                  ? startableSession.status === "IN_PROGRESS"
                    ? "Pick up where you left off"
                    : "Catch up"
                  : "Up next"}
              </p>
              <p className="truncate text-heading text-foreground">
                {((startableSession.workout as Record<string, unknown> | null)?.name as string) ?? "Next workout"}
              </p>
              <p className="text-body text-muted-foreground">
                {startablePick?.overdue && "Scheduled "}
                {formatWeekdayDate(toLocalCalendarDate(startableSession.scheduledDate as string | Date))}
                {startablePick?.overdue && " — you can still do it today"}
              </p>
            </div>
            <Button className="h-11 shrink-0 sm:h-9" asChild>
              <Link href={`/sessions/${startableSession.id as string}`}>
                <Play className="size-4 fill-current" />
                Start workout
              </Link>
            </Button>
          </div>
        )}

        <TabsContent value="overview" className="flex flex-col gap-4">
          {equipmentNeeded.length > 0 && (
            <SectionCard title="Equipment needed" icon={Dumbbell}>
              <div className="flex flex-wrap gap-2">
                {equipmentNeeded.map((eq) => (
                  <Badge key={eq} variant="secondary" className="text-xs">
                    {eq}
                  </Badge>
                ))}
              </div>
            </SectionCard>
          )}
          {workouts.length === 0 ? (
            <Card className="gap-0 py-0">
              <EmptyState
                icon={Dumbbell}
                title="No workouts yet"
                description="Edit this program to add workouts."
              />
            </Card>
          ) : (
            <div className="space-y-3">
              {weekNumbers.map((weekIdx) => {
                const weekWorkouts = weekGroups[weekIdx].slice().sort(
                  (a, b) => ((a.dayIndex as number) ?? 0) - ((b.dayIndex as number) ?? 0)
                );
                const isSingleWeek = weekNumbers.length === 1;
                const isWeekExpanded = isSingleWeek || expandedWeeks.has(weekIdx);
                const sessionCount = weekWorkouts.length;

                return (
                  <Card key={weekIdx} className="gap-0 py-0">
                    {!isSingleWeek && (
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-4 text-left outline-none sm:px-5 transition-colors hover:bg-surface-muted focus-visible:bg-surface-muted motion-reduce:transition-none"
                        onClick={() => toggleWeek(weekIdx)}
                      >
                        {isWeekExpanded ? (
                          <ChevronDown className="size-4 text-muted-foreground shrink-0" />
                        ) : (
                          <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                        )}
                        <span className="text-heading text-foreground">Week {weekIdx + 1}</span>
                        <span className="text-body text-muted-foreground tabular-nums">
                          {pluralize(sessionCount, "session")}
                        </span>
                      </button>
                    )}

                    {/* Workouts for this week */}
                    {isWeekExpanded && (
                      <div className={cn(!isSingleWeek && "border-t border-border", "divide-y divide-border")}>
                        {weekWorkouts.map((workout, dayPos) => {
                          const wId = workout.id as string;
                          const isExpanded = expandedWorkouts.has(wId);
                          const blocks = (workout.blocks as Record<string, unknown>[]) || [];
                          const scheduledDate = workout.scheduledDate as string | null | undefined;
                          const videoUrl = workout.videoUrl as string | null | undefined;
                          const isVideo = isVideoWorkout({ videoUrl });

                          return (
                            <div
                              key={wId}
                              id={`workout-${wId}`}
                              className={cn(
                                "transition-colors duration-1000",
                                highlightedWorkoutId === wId && "bg-primary/10 ring-1 ring-inset ring-primary/40"
                              )}
                            >
                              {/* Session row */}
                              <div className="flex items-center transition-colors hover:bg-surface-muted/60 motion-reduce:transition-none">
                                <button
                                  type="button"
                                  // Phones: the counts drop to a second line so the name isn't squeezed out.
                                  className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3.5 text-left outline-none focus-visible:bg-surface-muted sm:flex-nowrap sm:px-5"
                                  onClick={() => toggleWorkout(wId)}
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="size-4 text-muted-foreground shrink-0" />
                                  ) : (
                                    <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                                  )}
                                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                                    {!(isResource && workouts.length === 1) && (
                                      <span className="shrink-0 rounded-md bg-surface-muted px-2 py-0.5 text-caption font-medium ring-1 ring-border">
                                        Day{" "}
                                        {isFollowAlong
                                          ? dayNumberFromIndices((workout.weekIndex as number) ?? 0, (workout.dayIndex as number) ?? 0)
                                          : dayPos + 1}
                                      </span>
                                    )}
                                    <span className="truncate text-label text-foreground">
                                      {workout.name as string}
                                    </span>
                                    {scheduledDate && (
                                      <span className="text-xs text-muted-foreground shrink-0">
                                        {formatShortDate(toLocalCalendarDate(scheduledDate))}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-3 max-sm:basis-full max-sm:pl-7 sm:ml-auto">
                                    {isVideo ? (
                                      <span className="inline-flex items-center gap-1 rounded-sm bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary ring-1 ring-primary/20">
                                        <Play className="size-3 fill-current" aria-hidden />
                                        {formatDuration(workout.videoDurationSec as number | null) ?? "Video"}
                                      </span>
                                    ) : (
                                      <>
                                        {!!workout.estimatedMinutes && (
                                          <span className="text-xs text-muted-foreground">
                                            ~{workout.estimatedMinutes as number} min
                                          </span>
                                        )}
                                        <span className="text-xs text-muted-foreground">
                                          {blocks.reduce((sum, b) => sum + ((b.exercises as unknown[]) || []).length, 0)} exercises
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </button>
                                {isResource && !isTrainer && (
                                  <Button
                                    size="sm"
                                    className="mr-4"
                                    disabled={startingWorkoutId !== null}
                                    onClick={() => void handleStartResourceWorkout(wId)}
                                  >
                                    {startingWorkoutId === wId ? (
                                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                                    ) : (
                                      <Play className="mr-1.5 size-3.5 fill-current" />
                                    )}
                                    {startingWorkoutId === wId ? "Starting..." : "Start session"}
                                  </Button>
                                )}
                                {isTrainer && (
                                  <button
                                    type="button"
                                    className="mr-2 flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none sm:mr-3 sm:size-8 transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                    title="Voice note"
                                    aria-label={`Voice note for ${workout.name as string}`}
                                    onClick={() => setVoiceMemoWorkout({ id: wId, name: workout.name as string })}
                                  >
                                    <Mic className="size-4" />
                                  </button>
                                )}
                              </div>

                              {/* Expanded blocks */}
                              {isExpanded && (
                                <div className="space-y-3 bg-surface-muted/50 px-3 pt-1 pb-3 sm:px-5 sm:pb-4">
                                  {isVideo && videoUrl && (
                                    <div className="space-y-3 rounded-lg border border-border bg-card p-3 sm:p-4">
                                      <UniversalVideoPlayer url={videoUrl} className="max-w-xl" />
                                      {!!workout.description && (
                                        <p className="whitespace-pre-line text-body text-muted-foreground">
                                          {workout.description as string}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                  {blocks.map((block) => {
                                    const bExercises = (block.exercises as Record<string, unknown>[]) || [];
                                    return (
                                      <div key={block.id as string} className="rounded-lg border border-border bg-card p-3 sm:p-4">
                                        <div className="mb-3 flex flex-wrap items-center gap-2">
                                          <span className="text-label text-foreground">
                                            {(block.name as string) || "Block"}
                                          </span>
                                          {(block.type as string) !== "NORMAL" && (
                                            <Badge variant="outline" className="text-xs">
                                              {formatBlockType(block.type as string)}
                                            </Badge>
                                          )}
                                          {(block.rounds as number) > 1 && (
                                            <Badge variant="secondary" className="text-xs">
                                              {pluralize(block.rounds as number, "round")}
                                            </Badge>
                                          )}
                                        </div>
                                        <div className="space-y-2">
                                          {bExercises.map((be) => {
                                            const exercise = be.exercise as Record<string, unknown>;
                                            const sets = (be.sets as Record<string, unknown>[]) || [];
                                            return (
                                              <div
                                                key={be.id as string}
                                                className="flex items-start gap-3 rounded-md bg-surface-muted p-3"
                                              >
                                                <div className="flex-1 min-w-0">
                                                  <div className="flex items-center gap-2 flex-wrap">
                                                    <button
                                                      type="button"
                                                      className="rounded-sm text-left text-label text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                                                      onClick={() => setDetailExercise(exercise)}
                                                    >
                                                      {exercise?.name as string}
                                                    </button>
                                                    {!!(exercise?.videoUrl) && (
                                                      <button
                                                        type="button"
                                                        className="inline-flex items-center gap-0.5 text-caption bg-primary/10 text-primary border border-primary/20 px-1.5 py-0.5 rounded-sm font-medium hover:bg-primary/15 transition-colors"
                                                        onClick={() => setDetailExercise(exercise)}
                                                      >
                                                        <Play className="size-2.5" /> Watch
                                                      </button>
                                                    )}
                                                  </div>
                                                  {!!(exercise?.description) && (
                                                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                                                      {exercise.description as string}
                                                    </p>
                                                  )}
                                                  {!!be.notes && (
                                                    <p className="text-xs text-muted-foreground mt-0.5 italic">
                                                      {be.notes as string}
                                                    </p>
                                                  )}
                                                  {sets.length > 0 && (
                                                    <div className="flex flex-wrap gap-2 mt-2">
                                                      <Badge variant="secondary" className="text-xs">
                                                        {summarizeSets(sets)}
                                                      </Badge>
                                                      {!!be.restSeconds && (
                                                        <Badge variant="outline" className="text-xs text-muted-foreground">
                                                          Rest {be.restSeconds as number}s
                                                        </Badge>
                                                      )}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
        {!isResource && (
          <TabsContent value="schedule">
            {isTrainer || adminMode ? (
              <ProgramScheduleView
                rawWorkouts={workouts}
                rawSessions={sessions}
                trainerName={trainerName}
                readOnly={!isTrainer}
              />
            ) : (
              <ClientProgramScheduleView rawSessions={sessions} canStart={canStartSessions} />
            )}
          </TabsContent>
        )}
      </Tabs>

      {/* Assign Dialog */}
      <AssignProgramDialog
        programId={program.id as string}
        programName={program.name as string}
        clients={clients}
        open={assignOpen}
        onOpenChange={setAssignOpen}
        schedulingType={program.schedulingType as string | null | undefined}
        assignAction={assignAction}
        initialClientId={initialAssignClientId}
      />

      <SellProgramDialog
        programId={program.id as string}
        open={sellOpen}
        onOpenChange={setSellOpen}
      />

      {/* Exercise Detail Modal */}
      <Dialog open={!!detailExercise} onOpenChange={(open) => !open && setDetailExercise(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{detailExercise?.name as string}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {!!(detailExercise?.videoUrl) ? (
              <div className="w-full aspect-video rounded-md overflow-hidden bg-black/10">
                <UniversalVideoPlayer
                  url={detailExercise.videoUrl as string}
                  provider={detailExercise.videoProvider as string | undefined}
                />
              </div>
            ) : (
              <div className="w-full flex items-center justify-center rounded-md bg-muted h-20">
                <p className="text-sm text-muted-foreground">No video available for this exercise</p>
              </div>
            )}
            {!!(detailExercise?.description) && (
              <p className="text-sm text-muted-foreground">{detailExercise.description as string}</p>
            )}
            {!!(detailExercise?.musclesTargeted) && (detailExercise.musclesTargeted as string[]).length > 0 && (
              <div className="text-sm">
                <span className="font-medium">Muscles targeted: </span>
                <span className="text-muted-foreground">{(detailExercise.musclesTargeted as string[]).join(", ")}</span>
              </div>
            )}
            {!!(detailExercise?.commonMistakes) && (
              <div className="text-sm">
                <span className="font-medium">Common mistakes: </span>
                <span className="text-muted-foreground">{detailExercise.commonMistakes as string}</span>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Voice Memo Dialog */}
      <Dialog open={!!voiceMemoWorkout} onOpenChange={(open) => !open && setVoiceMemoWorkout(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Voice note — {voiceMemoWorkout?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {memoLoading ? (
              <div className="flex justify-center py-6">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <>
                {trainerMemo && (
                  <VoiceMemoPlayer memo={trainerMemo} authorName={trainerName} />
                )}
                <VoiceMemoRecorder
                  workoutId={voiceMemoWorkout?.id ?? ""}
                  role="TRAINER"
                  onSuccess={(memo) => setTrainerMemo(memo)}
                  existingMemo={trainerMemo ?? undefined}
                />
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

