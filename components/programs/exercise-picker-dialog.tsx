"use client";

import { useState, useMemo, useTransition } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search, Play, X, Plus, ArrowLeft,
  ChevronDown, ChevronUp, Trash2, Check, Sparkles, Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { UniversalVideoPlayer } from "@/components/exercises/universal-video-player";
import { YouTubeVideoSearch } from "@/components/exercises/youtube-video-search";
import { MultiSelectFacet } from "@/components/shared/multi-select-facet";
import { MUSCLE_GROUPS, musclesToGroups, applyMuscleGroupSelection } from "@/lib/utils/constants";
import { MuscleGroupChips } from "@/components/exercises/muscle-group-chips";
import { ExerciseContextSelector } from "@/components/exercises/exercise-context-selector";
import type { ExerciseContext } from "@/lib/utils/exercise-context";
import { createOrganizationExerciseAction } from "@/actions/exercise-actions";
import { isYouTubeUrl, hasRealVideoUrl, parseYoutubeUrls } from "@/lib/utils/video";
import { toast } from "sonner";
import { resolvePickerTabs, mergeExercisesForPicker, type ExerciseSourcePreference } from "@/lib/utils/exercise-picker";
import { pluralize, formatBodyRegion, formatDifficulty, formatExercisePhase } from "@/lib/utils/formatting";
import { EmptyState } from "@/components/shared/empty-state";

interface Exercise {
  id: string;
  name: string;
  bodyRegion: string[];
  difficultyLevel: string | null;
  defaultReps?: number | null;
  musclesTargeted?: string[];
  description?: string | null;
  videoUrl?: string | null;
  videoProvider?: string | null;
  exercisePhases?: string[];
  source?: string | null;
  organizationId?: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exercises: Exercise[];
  /** `createdFrom` is set for an exercise created from a `createNames` draft: the name it was seeded with. */
  onSelect: (exercise: Exercise, meta?: { createdFrom?: string }) => void;
  organizationOrganizationId?: string | null;
  exerciseSourcePreference?: ExerciseSourcePreference;
  /**
   * Opens straight into "Create New" with one draft per name (e.g. exercises
   * named in an uploaded document). One name starts on AI Generate with the
   * video search pre-filled; several start on Manual.
   */
  createNames?: string[];
}

const PHASES = [
  { value: "all",           label: "All"          },
  { value: "WARMUP",        label: "Warm-up"      },
  { value: "ACTIVATION",    label: "Activation"   },
  { value: "STRENGTHENING", label: "Strengthening" },
  { value: "MOBILITY",      label: "Mobility"     },
  { value: "COOLDOWN",      label: "Cool-down"    },
] as const;

const REGIONS = [
  { value: "UPPER_BODY",  label: "Upper"       },
  { value: "LOWER_BODY",  label: "Lower"       },
  { value: "CORE",        label: "Core"        },
  { value: "FULL_BODY",   label: "Full Body"   },
  { value: "BALANCE",     label: "Balance"     },
  { value: "FLEXIBILITY", label: "Flexibility" },
] as const;

const DIFFICULTY_COLORS: Record<string, string> = {
  BEGINNER:     "bg-success-soft text-success-foreground border-success-border",
  INTERMEDIATE: "bg-warning-soft text-warning-foreground border-warning-border",
  ADVANCED:     "bg-danger-soft text-danger-foreground border-danger-border",
};

const DIFFICULTY_ITEMS: Record<string, string> = {
  UNSET: "Not set",
  BEGINNER: "Beginner",
  INTERMEDIATE: "Intermediate",
  ADVANCED: "Advanced",
};

const MAX_BATCH_SIZE = 15;

interface FilterBarProps {
  search: string;
  setSearch: (v: string) => void;
  phase: string;
  setPhase: (v: string) => void;
  bodyRegions: string[];
  setRegions: (v: string[]) => void;
  muscleGroups: string[];
  setMuscleGroups: (v: string[]) => void;
}

function FilterBar({ search, setSearch, phase, setPhase, bodyRegions, setRegions, muscleGroups, setMuscleGroups }: FilterBarProps) {
  function toggleRegion(value: string) {
    setRegions(bodyRegions.includes(value) ? bodyRegions.filter((r) => r !== value) : [...bodyRegions, value]);
  }
  return (
    <div className="px-4 pt-3 pb-2 space-y-2.5 shrink-0 border-b">
      {/* Phones: each chip group is one scrolling row so the filters don't
          push the exercise list out of the dialog. */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          placeholder="Search exercises..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-10 text-base sm:h-8 sm:text-sm"
        />
      </div>
      <div>
        <p className="text-caption font-semibold text-muted-foreground uppercase tracking-wide mb-1">Category</p>
        <div className="-mx-4 flex scrollbar-none gap-1 overflow-x-auto px-4 *:shrink-0 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {PHASES.map((p) => (
            <button key={p.value} type="button" onClick={() => setPhase(p.value)}
              className={cn("px-2.5 py-1.5 rounded-full text-xs font-medium border transition-colors sm:py-0.5",
                phase === p.value ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-border hover:border-primary/60 hover:text-foreground"
              )}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-caption font-semibold text-muted-foreground uppercase tracking-wide mb-1">Body region</p>
        <div className="-mx-4 flex scrollbar-none gap-1 overflow-x-auto px-4 *:shrink-0 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {REGIONS.map((r) => (
            <button key={r.value} type="button" onClick={() => toggleRegion(r.value)}
              className={cn("px-2.5 py-1.5 rounded-full text-xs font-medium border transition-colors sm:py-0.5",
                bodyRegions.includes(r.value) ? "bg-secondary text-secondary-foreground border-secondary" : "bg-background text-muted-foreground border-border hover:border-muted-foreground/50 hover:text-foreground"
              )}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-caption font-semibold text-muted-foreground uppercase tracking-wide mb-1">Muscle group</p>
        <MultiSelectFacet
          allLabel="All muscle groups"
          values={muscleGroups}
          options={MUSCLE_GROUPS}
          onChange={setMuscleGroups}
          searchPlaceholder="Search muscles..."
          triggerClassName="h-10 text-sm sm:h-8"
        />
      </div>
    </div>
  );
}

interface ExerciseListProps {
  list: Exercise[];
  phase: string;
  setPhase: (v: string) => void;
  bodyRegions: string[];
  setRegions: (v: string[]) => void;
  muscleGroups: string[];
  setMuscleGroups: (v: string[]) => void;
  selectedIds: Set<string>;
  onToggle: (ex: Exercise) => void;
  onPreview: (ex: Exercise) => void;
}

function ExerciseList({
  list,
  phase,
  setPhase,
  bodyRegions,
  setRegions,
  muscleGroups,
  setMuscleGroups,
  selectedIds,
  onToggle,
  onPreview,
}: ExerciseListProps) {
  return (
    <div className="flex-1 overflow-y-auto px-4 py-2">
      <p className="text-caption text-muted-foreground mb-1">{pluralize(list.length, "exercise")}</p>
      <div className="space-y-0.5">
        {list.map((ex) => {
          const isSelected = selectedIds.has(ex.id);
          return (
          <div key={ex.id} role="checkbox" aria-checked={isSelected} tabIndex={0}
            className={cn(
              "w-full text-left rounded-lg px-3 py-2.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isSelected ? "bg-primary/10 hover:bg-primary/15" : "hover:bg-muted/70"
            )}
            onClick={() => onToggle(ex)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(ex); }
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div
                className={cn(
                  "mt-0.5 size-4 shrink-0 rounded-sm border flex items-center justify-center",
                  isSelected ? "bg-primary border-primary text-primary-foreground" : "border-input"
                )}
              >
                {isSelected && <Check className="size-3" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-medium text-sm">{ex.name}</span>
                  {hasRealVideoUrl(ex.videoUrl) && (
                    <span
                      className="inline-flex items-center gap-0.5 text-caption bg-primary/10 text-primary border border-primary/20 px-1.5 py-0.5 rounded-sm font-medium shrink-0 hover:bg-primary/15 cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); onPreview(ex); }}
                    >
                      <Play className="size-2.5" /> Video
                    </span>
                  )}
                </div>
                {ex.description && (
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{ex.description}</p>
                )}
                <div className="flex flex-wrap gap-1 mt-1">
                  {ex.bodyRegion.map((region) => (
                    <Badge key={region} variant="secondary" className="text-caption px-1.5 py-0">
                      {formatBodyRegion(region)}
                    </Badge>
                  ))}
                  {ex.difficultyLevel && (
                    <Badge variant="outline" className={cn("text-caption px-1.5 py-0", DIFFICULTY_COLORS[ex.difficultyLevel])}>
                      {formatDifficulty(ex.difficultyLevel)}
                    </Badge>
                  )}
                  {ex.exercisePhases?.filter((p) => p !== "STRENGTHENING").map((p) => (
                    <Badge key={p} variant="outline" className="text-caption px-1.5 py-0 bg-brand-soft text-brand-foreground border-brand-border">
                      {formatExercisePhase(p)}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
          </div>
          );
        })}

        {list.length === 0 && (
          <EmptyState
            size="compact"
            icon={Search}
            title="No exercises found"
            description="Try a different search or filter."
            action={
              phase !== "all" || bodyRegions.length > 0 || muscleGroups.length > 0 ? (
                <Button variant="outline" size="sm"
                  onClick={() => { setPhase("all"); setRegions([]); setMuscleGroups([]); }}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
      </div>
    </div>
  );
}

function PhaseMultiSelect({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const options = [
    { value: "WARMUP", label: "Warm-up" },
    { value: "ACTIVATION", label: "Activation" },
    { value: "STRENGTHENING", label: "Strengthening" },
    { value: "MOBILITY", label: "Mobility" },
    { value: "COOLDOWN", label: "Cool-down" },
  ];
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const active = value.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(active ? value.filter((v) => v !== opt.value) : [...value, opt.value])}
            className={cn(
              "px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
              active
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-background text-muted-foreground border-border hover:border-primary/60 hover:text-foreground"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ─── Draft exercise model (shared by AI-generated and manual rows) ─────────

interface ExerciseFormShape {
  name: string;
  description: string;
  bodyRegion: string[];
  /** Raw stored muscle names (AI output or chip labels); edited as groups via MuscleGroupChips. */
  musclesTargeted: string[];
  difficultyLevel: string;
  exercisePhases: string[];
  videoUrl: string;
}

function emptyFormShape(): ExerciseFormShape {
  return {
    name: "",
    description: "",
    bodyRegion: [],
    musclesTargeted: [],
    difficultyLevel: "",
    exercisePhases: [],
    videoUrl: "",
  };
}

interface DraftExercise extends ExerciseFormShape {
  draftId: string;
  /** The `createNames` entry this draft was seeded from. */
  sourceName?: string;
  videoMode: "search" | "paste";
  expanded: boolean;
}

function makeDraft(overrides?: Partial<DraftExercise>): DraftExercise {
  return {
    ...emptyFormShape(),
    draftId: crypto.randomUUID(),
    videoMode: "search",
    expanded: true,
    ...overrides,
  };
}

function CreateExerciseFields({
  form,
  setForm,
}: {
  form: DraftExercise;
  setForm: (updater: DraftExercise | ((prev: DraftExercise) => DraftExercise)) => void;
}) {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`ex-name-${form.draftId}`} className="text-xs font-semibold">Name *</Label>
        <Input
          id={`ex-name-${form.draftId}`}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="e.g. Seated Hip Flexor Stretch"
          className="h-10 text-base sm:h-8 sm:text-sm"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs font-semibold">Body region</Label>
        <div className="flex flex-wrap gap-1.5">
          {REGIONS.map((r) => {
            const active = form.bodyRegion.includes(r.value);
            return (
              <button
                key={r.value}
                type="button"
                onClick={() => setForm((f) => ({
                  ...f,
                  bodyRegion: active ? f.bodyRegion.filter((v) => v !== r.value) : [...f.bodyRegion, r.value],
                }))}
                className={cn(
                  "px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground border-border hover:border-primary/60 hover:text-foreground"
                )}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>

      <MuscleGroupChips
        compact
        value={musclesToGroups(form.musclesTargeted)}
        onChange={(groups) => setForm((f) => ({ ...f, musclesTargeted: applyMuscleGroupSelection(f.musclesTargeted, groups) }))}
      />

      <div className="space-y-1.5">
        <Label className="text-xs font-semibold">Difficulty</Label>
        <Select items={DIFFICULTY_ITEMS} value={form.difficultyLevel || "UNSET"} onValueChange={(v) => setForm((f) => ({ ...f, difficultyLevel: (v === "UNSET" ? "" : v) as string }))}>
          <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="Select..." /></SelectTrigger>
          <SelectContent>
            <SelectItem value="UNSET">Not set</SelectItem>
            <SelectItem value="BEGINNER">Beginner</SelectItem>
            <SelectItem value="INTERMEDIATE">Intermediate</SelectItem>
            <SelectItem value="ADVANCED">Advanced</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs font-semibold">Phase(s)</Label>
        <PhaseMultiSelect
          value={form.exercisePhases}
          onChange={(next) => setForm((f) => ({ ...f, exercisePhases: next }))}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`ex-desc-${form.draftId}`} className="text-xs font-semibold">Description</Label>
        <Textarea
          id={`ex-desc-${form.draftId}`}
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          placeholder="Brief description..."
          className="text-base resize-none h-16 sm:text-sm"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs font-semibold">Video</Label>
        <Tabs value={form.videoMode} onValueChange={(v) => setForm((f) => ({ ...f, videoMode: v as "search" | "paste" }))}>
          <TabsList className="grid grid-cols-2 h-7">
            <TabsTrigger value="search" className="text-xs">Search YouTube</TabsTrigger>
            <TabsTrigger value="paste" className="text-xs">Paste URL</TabsTrigger>
          </TabsList>
          <TabsContent value="search" className="mt-2">
            <YouTubeVideoSearch onSelect={(v) => setForm((f) => ({ ...f, videoUrl: v.videoUrl }))} />
            {form.videoUrl && isYouTubeUrl(form.videoUrl) && (
              <p className="text-xs text-muted-foreground mt-1">Selected: {form.videoUrl}</p>
            )}
          </TabsContent>
          <TabsContent value="paste" className="mt-2">
            <Input
              value={form.videoUrl}
              onChange={(e) => setForm((f) => ({ ...f, videoUrl: e.target.value }))}
              placeholder="YouTube or Vimeo URL"
              className="h-10 text-base sm:h-8 sm:text-sm"
            />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}

function DraftExerciseCard({
  draft,
  index,
  onUpdate,
  onRemove,
  removeDisabled,
}: {
  draft: DraftExercise;
  index: number;
  onUpdate: (updater: DraftExercise | ((prev: DraftExercise) => DraftExercise)) => void;
  onRemove: () => void;
  removeDisabled?: boolean;
}) {
  const isReady = !!draft.name.trim();
  return (
    <div className={cn("rounded-lg border bg-background transition-colors", isReady && "border-success-border")}>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-caption font-semibold text-foreground">
          {index + 1}
        </span>
        <p className="flex-1 truncate text-sm font-medium">{draft.name || "Untitled exercise"}</p>
        {draft.videoUrl && (
          <Badge variant="secondary" className="shrink-0 gap-1 text-caption">
            <Play className="size-2.5" /> Video
          </Badge>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={draft.expanded ? "Collapse" : "Expand"}
          onClick={() => onUpdate((f) => ({ ...f, expanded: !f.expanded }))}
          className="text-muted-foreground"
        >
          {draft.expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Remove exercise"
          onClick={onRemove}
          disabled={removeDisabled}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      {draft.expanded && (
        <div className="space-y-4 border-t px-3 py-3">
          <CreateExerciseFields form={draft} setForm={onUpdate} />
        </div>
      )}
    </div>
  );
}

interface AiSearchVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  videoUrl: string;
}

function VideoMultiSelectGrid({
  videos,
  selectedIds,
  onToggle,
  onSelectAll,
  onDeselectAll,
  onPreview,
}: {
  videos: AiSearchVideo[];
  selectedIds: Set<string>;
  onToggle: (videoId: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onPreview: (video: AiSearchVideo) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{selectedIds.size}</span> of {videos.length} selected
        </p>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-caption" onClick={onSelectAll}>Select all</Button>
          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-caption" onClick={onDeselectAll}>Deselect all</Button>
        </div>
      </div>
      <div className="max-h-56 overflow-y-auto rounded-lg border divide-y">
        {videos.map((v) => {
          const selected = selectedIds.has(v.videoId);
          return (
            <div
              key={v.videoId}
              role="button"
              tabIndex={0}
              onClick={() => onToggle(v.videoId)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onToggle(v.videoId);
                }
              }}
              className={cn(
                "flex w-full cursor-pointer items-center gap-2.5 px-2.5 py-2 text-left transition-colors hover:bg-muted/50",
                selected && "bg-primary/5"
              )}
            >
              <div className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded border-2 transition-colors",
                selected ? "border-primary bg-primary text-primary-foreground" : "border-border"
              )}>
                {selected && <Check className="size-2.5" />}
              </div>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onPreview(v); }}
                className="group relative h-9 w-14 shrink-0 overflow-hidden rounded"
                title="Preview video"
              >
                {v.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={v.thumbnailUrl} alt="" className="size-full object-cover" />
                ) : (
                  <div className="size-full bg-muted" />
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/40">
                  <Play className="size-3.5 text-white opacity-0 transition-opacity group-hover:opacity-100" />
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{v.title}</p>
                <p className="truncate text-caption text-muted-foreground">{v.channelTitle}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ExercisePickerDialog({
  open,
  onOpenChange,
  exercises,
  onSelect,
  organizationOrganizationId,
  exerciseSourcePreference,
  createNames,
}: Props) {
  const [search, setSearch]     = useState("");
  const [selectedExerciseIds, setSelectedExerciseIds] = useState<Set<string>>(new Set());
  const [phase, setPhase]       = useState<string>("all");
  const [bodyRegions, setRegions] = useState<string[]>([]);
  const [muscleGroups, setMuscleGroups] = useState<string[]>([]);
  const [videoPreview, setVideoPreview] = useState<Exercise | null>(null);
  const [videoUrlPreview, setVideoUrlPreview] = useState<{ videoId: string; url: string; title: string } | null>(null);
  const [view, setView] = useState<"list" | "create">("list");
  const [localExercises, setLocalExercises] = useState<Exercise[]>([]);
  const [isPending, startTransition] = useTransition();
  const [createTab, setCreateTab] = useState<"ai" | "manual">("ai");

  const [aiContexts, setAiContexts] = useState<ExerciseContext[]>(["CLINICAL"]);
  const [aiVideoMode, setAiVideoMode] = useState<"paste" | "search">("search");
  const [aiSearchQuery, setAiSearchQuery] = useState("");
  const [aiSearchLoading, setAiSearchLoading] = useState(false);
  const [aiSearchVideos, setAiSearchVideos] = useState<AiSearchVideo[]>([]);
  const [aiSelectedVideoIds, setAiSelectedVideoIds] = useState<Set<string>>(new Set());
  const [aiPasteText, setAiPasteText] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiProgress, setAiProgress] = useState({ done: 0, total: 0 });
  const [aiDrafts, setAiDrafts] = useState<DraftExercise[]>([]);

  const [manualDrafts, setManualDrafts] = useState<DraftExercise[]>([makeDraft()]);

  // Seed the create view each time the dialog opens with names to create.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && createNames?.length) {
      setView("create");
      setCreateTab(createNames.length === 1 ? "ai" : "manual");
      setAiSearchQuery(createNames.length === 1 ? createNames[0] : "");
      setManualDrafts(createNames.map((name) => makeDraft({ name, sourceName: name })));
    }
  }
  // A single seeded name is kept on AI drafts, so the exercise is saved under
  // the name the trainer is creating it for, not whatever the video calls it.
  const seededName = createNames?.length === 1 ? createNames[0] : undefined;

  const allExercises = useMemo(
    () => [...exercises, ...localExercises],
    [exercises, localExercises]
  );

  const universalExercises = useMemo(
    () => allExercises.filter((ex) => ex.source === "UNIVERSAL"),
    [allExercises]
  );

  const myOrganizationExercises = useMemo(
    () => allExercises.filter(
      (ex) => ex.source === "ORGANIZATION" && ex.organizationId === organizationOrganizationId
    ),
    [allExercises, organizationOrganizationId]
  );

  function applyFilters(list: Exercise[]) {
    const q = search.toLowerCase();
    return list.filter((ex) => {
      if (q && !ex.name.toLowerCase().includes(q)) return false;
      if (phase !== "all") {
        const phases = ex.exercisePhases?.length ? ex.exercisePhases : ["STRENGTHENING"];
        if (!phases.includes(phase)) return false;
      }
      if (bodyRegions.length > 0 && !ex.bodyRegion.some((r) => bodyRegions.includes(r))) return false;
      if (muscleGroups.length > 0 && !musclesToGroups(ex.musclesTargeted ?? []).some((g) => muscleGroups.includes(g))) return false;
      return true;
    });
  }

  const { showUniversal, showOrganization } = resolvePickerTabs(
    exerciseSourcePreference,
    !!organizationOrganizationId
  );

  const mergedExercises = useMemo(
    () => mergeExercisesForPicker(
      showUniversal ? universalExercises : [],
      showOrganization ? myOrganizationExercises : [],
      organizationOrganizationId
    ),
    [universalExercises, myOrganizationExercises, showUniversal, showOrganization, organizationOrganizationId]
  );

  const filteredExercises = useMemo(() => applyFilters(mergedExercises), [mergedExercises, search, phase, bodyRegions, muscleGroups]);

  // ── AI search ────────────────────────────────────────────────────────────

  async function runAiSearch() {
    if (!aiSearchQuery.trim()) {
      toast.error("Enter a search term");
      return;
    }
    setAiSearchLoading(true);
    setAiSearchVideos([]);
    setAiSelectedVideoIds(new Set());
    try {
      const res = await fetch(`/api/youtube/search-videos?q=${encodeURIComponent(aiSearchQuery)}`);
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Search failed");
        return;
      }
      setAiSearchVideos(json.videos);
      if (json.total === 0) toast.info("No videos found — try different search terms");
    } catch {
      toast.error("Search failed — try again");
    } finally {
      setAiSearchLoading(false);
    }
  }

  function toggleAiVideoSelection(videoId: string) {
    setAiSelectedVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  const aiPastedUrls = useMemo(() => parseYoutubeUrls(aiPasteText), [aiPasteText]);
  const aiSelectedCount = aiVideoMode === "search" ? aiSelectedVideoIds.size : aiPastedUrls.length;

  async function handleGenerateWithAi() {
    const urls = aiVideoMode === "search"
      ? aiSearchVideos.filter((v) => aiSelectedVideoIds.has(v.videoId)).map((v) => v.videoUrl)
      : aiPastedUrls;

    if (!urls.length) {
      toast.error("Select at least one video");
      return;
    }
    if (urls.length > MAX_BATCH_SIZE) {
      toast.error(`Select at most ${MAX_BATCH_SIZE} videos at a time`);
      return;
    }

    setAiGenerating(true);
    setAiProgress({ done: 0, total: urls.length });
    let successCount = 0;

    for (const url of urls) {
      try {
        const res = await fetch("/api/ai/generate-exercise-metadata", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ youtubeUrl: url, contexts: aiContexts }),
        });
        const json = await res.json();
        if (!res.ok) {
          toast.error(`Skipped one video: ${json.error ?? "generation failed"}`);
          setAiProgress((p) => ({ ...p, done: p.done + 1 }));
          continue;
        }
        const d = json.data;
        setAiDrafts((prev) => [...prev, makeDraft({
          name: seededName ?? d.exerciseName ?? "",
          sourceName: seededName,
          description: d.description ?? "",
          bodyRegion: d.bodyRegion ?? [],
          musclesTargeted: d.musclesTargeted ?? [],
          difficultyLevel: d.difficultyLevel ?? "",
          exercisePhases: d.exercisePhases ?? [],
          videoUrl: d.videoUrl ?? url,
        })]);
        successCount++;
      } catch {
        toast.error("Failed to generate one exercise — skipped");
      }
      setAiProgress((p) => ({ ...p, done: p.done + 1 }));
    }

    setAiGenerating(false);
    setAiProgress({ done: 0, total: 0 });

    if (successCount > 0) {
      toast.success(`${pluralize(successCount, "exercise")} generated — review below`);
      setAiSearchVideos([]);
      setAiSelectedVideoIds(new Set());
      setAiSearchQuery("");
      setAiPasteText("");
    }
  }

  function updateAiDraft(draftId: string, updater: DraftExercise | ((prev: DraftExercise) => DraftExercise)) {
    setAiDrafts((prev) => prev.map((d) => {
      if (d.draftId !== draftId) return d;
      return typeof updater === "function" ? updater(d) : updater;
    }));
  }

  function removeAiDraft(draftId: string) {
    setAiDrafts((prev) => prev.filter((d) => d.draftId !== draftId));
  }

  function updateManualDraft(draftId: string, updater: DraftExercise | ((prev: DraftExercise) => DraftExercise)) {
    setManualDrafts((prev) => prev.map((d) => {
      if (d.draftId !== draftId) return d;
      return typeof updater === "function" ? updater(d) : updater;
    }));
  }

  function addManualDraft() {
    setManualDrafts((prev) => [...prev, makeDraft()]);
  }

  function removeManualDraft(draftId: string) {
    setManualDrafts((prev) => prev.length > 1 ? prev.filter((d) => d.draftId !== draftId) : prev);
  }

  function handleClose() {
    setView("list");
    setSelectedExerciseIds(new Set());
    setCreateTab("ai");
    setAiContexts(["CLINICAL"]);
    setAiVideoMode("search");
    setAiSearchQuery("");
    setAiSearchVideos([]);
    setAiSelectedVideoIds(new Set());
    setAiPasteText("");
    setAiDrafts([]);
    setManualDrafts([makeDraft()]);
    onOpenChange(false);
  }

  function toggleExerciseSelection(ex: Exercise) {
    setSelectedExerciseIds((prev) => {
      const next = new Set(prev);
      if (next.has(ex.id)) next.delete(ex.id);
      else next.add(ex.id);
      return next;
    });
  }

  function handleAddSelected() {
    const byId = new Map(allExercises.map((ex) => [ex.id, ex]));
    for (const id of selectedExerciseIds) {
      const ex = byId.get(id);
      if (ex) onSelect(ex);
    }
    handleClose();
  }

  function handleCreateBatch(drafts: DraftExercise[]) {
    const ready = drafts.filter((d) => d.name.trim());
    if (!ready.length) {
      toast.error("Add a name to at least one exercise");
      return;
    }

    startTransition(async () => {
      const results = await Promise.all(ready.map((d) =>
        createOrganizationExerciseAction({
          name: d.name,
          description: d.description || undefined,
          bodyRegion: d.bodyRegion.length ? d.bodyRegion : undefined,
          musclesTargeted: d.musclesTargeted,
          difficultyLevel: d.difficultyLevel || undefined,
          exercisePhases: d.exercisePhases,
          videoUrl: d.videoUrl || undefined,
        })
      ));

      const created: { exercise: Exercise; createdFrom?: string }[] = [];
      let failureCount = 0;
      results.forEach((result, i) => {
        if (result.success) {
          created.push({ createdFrom: ready[i].sourceName, exercise: {
            id: result.data.id,
            name: result.data.name,
            bodyRegion: result.data.bodyRegion,
            musclesTargeted: result.data.musclesTargeted,
            difficultyLevel: result.data.difficultyLevel || "",
            exercisePhases: result.data.exercisePhases ?? [],
            videoUrl: result.data.videoUrl ?? null,
            videoProvider: result.data.videoProvider ?? null,
            description: result.data.description ?? null,
            source: "ORGANIZATION",
            organizationId: result.data.organizationId ?? null,
          } });
        } else {
          failureCount++;
          toast.error(`"${ready[i].name}": ${result.error}`);
        }
      });

      if (created.length) {
        setLocalExercises((prev) => [...prev, ...created.map((c) => c.exercise)]);
        created.forEach((c) => onSelect(c.exercise, c.createdFrom ? { createdFrom: c.createdFrom } : undefined));
        toast.success(
          `${pluralize(created.length, "exercise")} created and added to program` +
          (failureCount ? ` (${failureCount} failed)` : "")
        );
        handleClose();
      }
    });
  }

  const activeDrafts = createTab === "ai" ? aiDrafts : manualDrafts;
  const readyCount = activeDrafts.filter((d) => d.name.trim()).length;

  function handleSubmitCurrentTab() {
    if (createTab === "ai") handleCreateBatch(aiDrafts);
    else handleCreateBatch(manualDrafts);
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="sm:max-w-3xl h-[88vh] flex flex-col gap-0 p-0 overflow-hidden" showCloseButton={false}>
          <DialogHeader className="px-4 pt-4 pb-3 border-b shrink-0">
            <div className="flex items-center justify-between gap-2">
              {view === "create" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setView("list")}
                  className="-ml-2 gap-1.5 text-sm font-semibold"
                >
                  <ArrowLeft className="size-4" />
                  Create new exercise
                </Button>
              ) : (
                <DialogTitle>Add exercise</DialogTitle>
              )}
              <div className="flex items-center gap-1.5 shrink-0">
                {view === "list" && organizationOrganizationId && (
                  <Button type="button" variant="outline" size="sm" className="h-9 gap-1 text-xs sm:h-7" onClick={() => setView("create")}>
                    <Plus className="size-3.5" />
                    Create new
                  </Button>
                )}
                <Button type="button" variant="ghost" size="icon-sm" className="max-sm:size-10" onClick={handleClose}>
                  <X className="size-4" />
                  <span className="sr-only">Close</span>
                </Button>
              </div>
            </div>
          </DialogHeader>

          {view === "create" ? (
            <div className="flex flex-col flex-1 overflow-hidden">
              <div className="flex-1 overflow-y-auto px-4 py-4">
                <Tabs value={createTab} onValueChange={(v) => setCreateTab(v as "ai" | "manual")}>
                  <TabsList className="grid grid-cols-2 mb-4">
                    <TabsTrigger value="ai">AI generate</TabsTrigger>
                    <TabsTrigger value="manual">Manual</TabsTrigger>
                  </TabsList>

                  <TabsContent value="ai" className="mt-0 space-y-4">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold">Exercise context</Label>
                      <ExerciseContextSelector value={aiContexts} onChange={setAiContexts} compact />
                      <p className="text-caption text-muted-foreground">Select one or both.</p>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold">Video(s)</Label>
                      <p className="text-xs text-muted-foreground">
                        Select multiple videos below, then generate exercise details for all of them at once.
                      </p>
                      <Tabs value={aiVideoMode} onValueChange={(v) => setAiVideoMode(v as "paste" | "search")}>
                        <TabsList className="grid grid-cols-2 h-7">
                          <TabsTrigger value="search" className="text-xs">Search YouTube</TabsTrigger>
                          <TabsTrigger value="paste" className="text-xs">Paste URLs</TabsTrigger>
                        </TabsList>
                        <TabsContent value="search" className="mt-2 space-y-2">
                          <div className="flex gap-2">
                            <Input
                              value={aiSearchQuery}
                              onChange={(e) => setAiSearchQuery(e.target.value)}
                              placeholder="e.g. Single Leg RDL"
                              className="h-10 text-base flex-1 sm:h-8 sm:text-sm"
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); runAiSearch(); } }}
                            />
                            <Button type="button" size="sm" className="h-10 shrink-0 text-xs sm:h-8" disabled={aiSearchLoading} onClick={runAiSearch}>
                              <Search className="size-3.5 mr-1" />
                              {aiSearchLoading ? "Searching..." : "Search"}
                            </Button>
                          </div>
                          {aiSearchVideos.length > 0 && (
                            <VideoMultiSelectGrid
                              videos={aiSearchVideos}
                              selectedIds={aiSelectedVideoIds}
                              onToggle={toggleAiVideoSelection}
                              onSelectAll={() => setAiSelectedVideoIds(new Set(aiSearchVideos.map((v) => v.videoId)))}
                              onDeselectAll={() => setAiSelectedVideoIds(new Set())}
                              onPreview={(v) => setVideoUrlPreview({ videoId: v.videoId, url: v.videoUrl, title: v.title })}
                            />
                          )}
                        </TabsContent>
                        <TabsContent value="paste" className="mt-2 space-y-1.5">
                          <Textarea
                            value={aiPasteText}
                            onChange={(e) => setAiPasteText(e.target.value)}
                            placeholder={"https://www.youtube.com/watch?v=abc123\nhttps://youtu.be/def456"}
                            rows={4}
                            className="font-mono text-base resize-none sm:text-xs"
                          />
                          <p className="text-xs text-muted-foreground">
                            {aiPastedUrls.length > 0
                              ? <span className="text-foreground font-medium">{pluralize(aiPastedUrls.length, "valid YouTube URL")} detected</span>
                              : "One URL per line"}
                          </p>
                        </TabsContent>
                      </Tabs>

                      {aiSelectedCount > MAX_BATCH_SIZE && (
                        <p className="text-xs text-destructive">Select at most {MAX_BATCH_SIZE} videos at a time.</p>
                      )}

                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs w-full"
                        disabled={aiSelectedCount === 0 || aiSelectedCount > MAX_BATCH_SIZE || aiGenerating}
                        onClick={handleGenerateWithAi}
                      >
                        {aiGenerating ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Sparkles className="mr-1.5 size-3.5" />}
                        {aiGenerating
                          ? `Generating ${aiProgress.done + 1} of ${aiProgress.total}…`
                          : aiSelectedCount > 0 ? `Generate ${pluralize(aiSelectedCount, "exercise")} with AI` : "Generate exercises with AI"}
                      </Button>
                      {aiGenerating && (
                        <Progress value={aiProgress.total > 0 ? Math.round((aiProgress.done / aiProgress.total) * 100) : 0} className="h-1.5" />
                      )}
                    </div>

                    {aiDrafts.length > 0 && (
                      <div className="space-y-2 pt-2 border-t">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                          {pluralize(aiDrafts.length, "exercise")} to review
                        </p>
                        <div className="space-y-2">
                          {aiDrafts.map((draft, index) => (
                            <DraftExerciseCard
                              key={draft.draftId}
                              draft={draft}
                              index={index}
                              onUpdate={(updater) => updateAiDraft(draft.draftId, updater)}
                              onRemove={() => removeAiDraft(draft.draftId)}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="manual" className="mt-0 space-y-3">
                    {manualDrafts.map((draft, index) => (
                      <DraftExerciseCard
                        key={draft.draftId}
                        draft={draft}
                        index={index}
                        onUpdate={(updater) => updateManualDraft(draft.draftId, updater)}
                        onRemove={() => removeManualDraft(draft.draftId)}
                        removeDisabled={manualDrafts.length === 1}
                      />
                    ))}
                    <Button type="button" variant="outline" size="sm" className="w-full h-8 text-xs gap-1" onClick={addManualDraft}>
                      <Plus className="size-3.5" />
                      Add another exercise
                    </Button>
                  </TabsContent>
                </Tabs>
              </div>

              <div className="flex shrink-0 flex-col-reverse gap-2 border-t bg-background px-4 py-3 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-full text-xs sm:h-8 sm:w-auto sm:flex-1"
                  onClick={() => (createNames?.length ? handleClose() : setView("list"))}
                >
                  Cancel
                </Button>
                <Button type="button" className="h-10 w-full text-xs sm:h-8 sm:w-auto sm:flex-1" disabled={isPending || readyCount === 0} onClick={handleSubmitCurrentTab}>
                  {isPending
                    ? "Creating..."
                    : readyCount > 0 ? `Create ${pluralize(readyCount, "exercise")} and add to program` : "Create exercises and add to program"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <FilterBar
                search={search}
                setSearch={setSearch}
                phase={phase}
                setPhase={setPhase}
                bodyRegions={bodyRegions}
                setRegions={setRegions}
                muscleGroups={muscleGroups}
                setMuscleGroups={setMuscleGroups}
              />
              <ExerciseList
                list={filteredExercises}
                phase={phase}
                setPhase={setPhase}
                bodyRegions={bodyRegions}
                setRegions={setRegions}
                muscleGroups={muscleGroups}
                setMuscleGroups={setMuscleGroups}
                selectedIds={selectedExerciseIds}
                onToggle={toggleExerciseSelection}
                onPreview={setVideoPreview}
              />
              <div className="flex shrink-0 flex-col-reverse gap-2 border-t bg-background px-4 py-3 sm:flex-row">
                <Button type="button" variant="outline" className="h-10 w-full text-xs sm:h-8 sm:w-auto sm:flex-1" onClick={handleClose}>Cancel</Button>
                <Button
                  type="button"
                  className="h-10 w-full text-xs sm:h-8 sm:w-auto sm:flex-1"
                  disabled={selectedExerciseIds.size === 0}
                  onClick={handleAddSelected}
                >
                  {selectedExerciseIds.size > 0 ? `Add ${pluralize(selectedExerciseIds.size, "exercise")}` : "Add exercises"}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!videoPreview} onOpenChange={(o) => { if (!o) setVideoPreview(null); }}>
        <DialogContent className="sm:max-w-2xl gap-0 p-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <p className="font-semibold text-sm truncate pr-4">{videoPreview?.name}</p>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={() => setVideoPreview(null)} className="shrink-0 text-muted-foreground">
              <X className="size-4" />
            </Button>
          </div>
          <div className="w-full bg-black">
            {videoPreview?.videoUrl && (
              <UniversalVideoPlayer url={videoPreview.videoUrl} provider={videoPreview.videoProvider} autoPlay />
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!videoUrlPreview} onOpenChange={(o) => { if (!o) setVideoUrlPreview(null); }}>
        <DialogContent className="sm:max-w-2xl gap-0 p-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <p className="font-semibold text-sm truncate pr-4">{videoUrlPreview?.title}</p>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={() => setVideoUrlPreview(null)} className="shrink-0 text-muted-foreground">
              <X className="size-4" />
            </Button>
          </div>
          <div className="w-full bg-black">
            {videoUrlPreview?.url && (
              <UniversalVideoPlayer url={videoUrlPreview.url} autoPlay />
            )}
          </div>
          <div className="flex justify-end gap-2 px-4 py-3 border-t">
            <Button type="button" variant="outline" size="sm" onClick={() => setVideoUrlPreview(null)}>
              Close
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (videoUrlPreview) toggleAiVideoSelection(videoUrlPreview.videoId);
                setVideoUrlPreview(null);
              }}
            >
              {videoUrlPreview && aiSelectedVideoIds.has(videoUrlPreview.videoId) ? "Deselect video" : "Select video"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
