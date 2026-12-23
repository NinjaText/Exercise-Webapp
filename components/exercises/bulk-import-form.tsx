"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/shared/status-badge";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { BODY_REGIONS, DIFFICULTY_LEVELS, musclesToGroups, applyMuscleGroupSelection } from "@/lib/utils/constants";
import { EquipmentPicker } from "@/components/equipment/equipment-picker";
import { MuscleGroupChips } from "@/components/exercises/muscle-group-chips";
import {
  bulkCreateExercisesAction,
  checkBulkExerciseConflictsAction,
  type BulkExerciseInput,
} from "@/actions/bulk-exercise-actions";
import { isYouTubeUrl, isYouTubePlaylistUrl } from "@/lib/utils/video";
import type { ExerciseContext } from "@/lib/utils/exercise-context";
import { ExerciseContextSelector, describeExerciseContexts } from "@/components/exercises/exercise-context-selector";
import { toast } from "sonner";
import {
  Loader2, Sparkles, ChevronDown, ChevronUp,
  Trash2, CheckCircle2, Video,
  Youtube, ListVideo, Search, ClipboardCheck, TriangleAlert,
} from "lucide-react";
import { pluralize } from "@/lib/utils/formatting";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const DIFFICULTY_ITEMS: Record<string, string> = Object.fromEntries(
  DIFFICULTY_LEVELS.map((d) => [d.value, d.label])
);

const EXERCISE_PHASES = [
  { value: "WARMUP", label: "Warm-up" },
  { value: "ACTIVATION", label: "Activation" },
  { value: "STRENGTHENING", label: "Strengthening" },
  { value: "MOBILITY", label: "Mobility" },
  { value: "COOLDOWN", label: "Cool-down" },
] as const;

type AiStatus = "idle" | "loading" | "done" | "error";
const IMPORT_MODES = ["youtube", "playlist", "search"] as const;
type ImportMode = (typeof IMPORT_MODES)[number];

interface PlaylistVideo {
  videoId: string;
  title: string;
  thumbnailUrl: string;
  videoUrl: string;
  position: number;
}

interface SearchVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  videoUrl: string;
}

/** Shared shape the video-selection grid renders — subtitle differs per mode
 *  (playlist position vs. channel name). */
interface SelectableVideo {
  videoId: string;
  title: string;
  subtitle: string;
  thumbnailUrl: string;
  videoUrl: string;
}

function VideoSelectionGrid({
  videos,
  selectedIds,
  onToggle,
  onSelectAll,
  onDeselectAll,
  maxSelectable,
  disabled,
}: {
  videos: SelectableVideo[];
  selectedIds: Set<string>;
  onToggle: (videoId: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  maxSelectable: number;
  disabled?: boolean;
}) {
  const selectedCount = selectedIds.size;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-muted-foreground">
          <span className="text-foreground font-semibold">{selectedCount}</span> of {videos.length} selected
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={onSelectAll} disabled={disabled}>
            Select all
          </Button>
          <Button variant="ghost" size="sm" onClick={onDeselectAll} disabled={disabled}>
            Deselect all
          </Button>
        </div>
      </div>

      <div className="max-h-96 overflow-y-auto rounded-lg border divide-y">
        {videos.map((video) => {
          const isSelected = selectedIds.has(video.videoId);
          return (
            <button
              key={video.videoId}
              type="button"
              onClick={() => onToggle(video.videoId)}
              disabled={disabled}
              className={[
                "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50",
                isSelected ? "bg-primary/5" : "",
              ].join(" ")}
            >
              <div className={[
                "flex size-5 shrink-0 items-center justify-center rounded border-2 transition-colors",
                isSelected ? "border-primary bg-primary text-primary-foreground" : "border-border",
              ].join(" ")}>
                {isSelected && <CheckCircle2 className="size-3" />}
              </div>
              {video.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={video.thumbnailUrl}
                  alt=""
                  className="h-10 w-16 shrink-0 rounded object-cover"
                />
              ) : (
                <div className="h-10 w-16 shrink-0 rounded bg-muted flex items-center justify-center">
                  <Youtube className="size-4 text-muted-foreground" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{video.title}</p>
                <p className="truncate text-xs text-muted-foreground">{video.subtitle}</p>
              </div>
            </button>
          );
        })}
      </div>

      {selectedCount > maxSelectable && (
        <p className="text-sm text-destructive">
          Select at most {maxSelectable} videos at a time to generate exercises.
        </p>
      )}
    </div>
  );
}

export interface ExerciseRow {
  rowId: string;
  videoUrl: string;
  videoFileName: string;
  imageUrl: string;
  name: string;
  description: string;
  instructions: string;
  bodyRegion: string[];
  difficultyLevel: string;
  exercisePhases: string[];
  /** Raw muscle names (AI output or chip labels); edited as groups via MuscleGroupChips. */
  musclesTargeted: string[];
  equipmentRequired: string[];
  contraindications: string;
  commonMistakes: string;
  defaultSets: string;
  defaultReps: string;
  isAssessment: boolean;
  aiStatus: AiStatus;
  expanded: boolean;
}

function makeRow(videoUrl: string, videoFileName: string, imageUrl = ""): ExerciseRow {
  return {
    rowId: crypto.randomUUID(),
    videoUrl,
    videoFileName,
    imageUrl,
    name: "",
    description: "",
    instructions: "",
    bodyRegion: [],
    difficultyLevel: "",
    exercisePhases: [],
    musclesTargeted: [],
    equipmentRequired: [],
    contraindications: "",
    commonMistakes: "",
    defaultSets: "3",
    defaultReps: "10",
    isAssessment: false,
    aiStatus: "idle",
    expanded: true,
  };
}

/** A duplicate found for one review row, keyed by rowId in the form's state. */
interface RowConflict {
  field: "name" | "videoUrl";
  existingName: string;
  /** The earlier row in this batch it clashes with; absent when it clashes with the library. */
  batchRowId?: string;
}

type ServerConflict = { index: number; field: "name" | "videoUrl"; existingName: string; batchIndex?: number };

/** Re-keys server conflicts (indexed by position in `sent`) onto rowIds. */
function conflictsByRowId(sent: ExerciseRow[], list: ServerConflict[]): Record<string, RowConflict[]> {
  const out: Record<string, RowConflict[]> = {};
  for (const c of list) {
    const rowId = sent[c.index]?.rowId;
    if (!rowId) continue;
    (out[rowId] ??= []).push({
      field: c.field,
      existingName: c.existingName,
      batchRowId: c.batchIndex !== undefined ? sent[c.batchIndex]?.rowId : undefined,
    });
  }
  return out;
}

function describeRowConflict(c: RowConflict, rows: ExerciseRow[]): string {
  if (c.batchRowId) {
    const n = rows.findIndex((r) => r.rowId === c.batchRowId) + 1;
    const other = n > 0 ? `row ${n}` : "another row";
    return c.field === "name" ? `Same name as ${other} ("${c.existingName}")` : `Same video as ${other}`;
  }
  return c.field === "name"
    ? `Already in your library as "${c.existingName}"`
    : `Video already used by "${c.existingName}" in your library`;
}

function parseYoutubeUrls(raw: string): string[] {
  return raw
    .split(/[\n,\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && isYouTubeUrl(s) && !isYouTubePlaylistUrl(s));
}

// ─── Main component ──────────────────────────────────────────────────────────

interface BulkImportFormProps {
  /** "universal" (super admin, /admin/exercises) publishes to the shared library and checks duplicates platform-wide. */
  scope?: "organization" | "universal";
  /** The tab to open on (the `?mode=` the Add exercises menu links with); anything else falls back to "youtube". */
  initialMode?: string;
}

export function BulkImportForm({ scope = "organization", initialMode }: BulkImportFormProps) {
  const router = useRouter();
  const universal = scope === "universal";

  const [mode, setMode] = useState<ImportMode>(
    IMPORT_MODES.find((m) => m === initialMode) ?? "youtube"
  );
  const [exerciseContexts, setExerciseContexts] = useState<ExerciseContext[]>(["CLINICAL"]);

  const [youtubeInput, setYoutubeInput] = useState("");
  const [ytProcessing, setYtProcessing] = useState(false);
  const [ytProgress, setYtProgress] = useState({ done: 0, total: 0 });

  // Playlist state
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistVideos, setPlaylistVideos] = useState<PlaylistVideo[]>([]);
  const [selectedVideoIds, setSelectedVideoIds] = useState<Set<string>>(new Set());

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchVideos, setSearchVideos] = useState<SearchVideo[]>([]);
  const [selectedSearchVideoIds, setSelectedSearchVideoIds] = useState<Set<string>>(new Set());

  const [rows, setRows] = useState<ExerciseRow[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [conflicts, setConflicts] = useState<Record<string, RowConflict[]>>({});
  const conflictCheckSeq = useRef(0);

  // Re-check for duplicates (library + within this batch) whenever a row's
  // name or video changes, so they're flagged on the row before Publish.
  const identityKey = rows.map((r) => `${r.rowId}\u0000${r.name.trim()}\u0000${r.videoUrl}`).join("\u0001");
  useEffect(() => {
    const seq = ++conflictCheckSeq.current;
    if (rows.length === 0) { setConflicts({}); return; }
    const sent = rows;
    const timer = setTimeout(async () => {
      const result = await checkBulkExerciseConflictsAction(
        sent.map((r) => ({ name: r.name, videoUrl: r.videoUrl || undefined })),
        { universal }
      ).catch(() => null);
      if (seq !== conflictCheckSeq.current || !result?.success) return;
      setConflicts(conflictsByRowId(sent, result.conflicts));
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only name/video edits matter
  }, [identityKey]);

  // ── Shared URL processing ────────────────────────────────────────────────────

  async function processUrlBatch(urls: string[]) {
    setYtProgress({ done: 0, total: urls.length });
    let successCount = 0;

    for (const url of urls) {
      try {
        const res = await fetch("/api/ai/generate-exercise-metadata", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ youtubeUrl: url, contexts: exerciseContexts }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          toast.error(`Skipped one URL: ${err.error ?? "failed"}`);
          setYtProgress((p) => ({ ...p, done: p.done + 1 }));
          continue;
        }

        const { data: d } = await res.json();
        const newRow = makeRow(d.videoUrl ?? url, d.exerciseName ?? url, d.imageUrl ?? "");
        newRow.name = d.exerciseName ?? "";
        newRow.description = d.description ?? "";
        newRow.instructions = d.instructions ?? "";
        newRow.bodyRegion = d.bodyRegion ?? [];
        newRow.difficultyLevel = d.difficultyLevel ?? "";
        newRow.exercisePhases = d.exercisePhases ?? [];
        newRow.musclesTargeted = d.musclesTargeted ?? [];
        newRow.equipmentRequired = d.equipmentRequired ?? [];
        newRow.contraindications = (d.contraindications ?? []).join(", ");
        newRow.commonMistakes = d.commonMistakes ?? "";
        newRow.defaultSets = String(d.defaultSets ?? 3);
        newRow.defaultReps = String(d.defaultReps ?? 10);
        newRow.isAssessment = d.isAssessment ?? false;
        newRow.aiStatus = "done";

        setRows((prev) => [...prev, newRow]);
        successCount++;
      } catch {
        toast.error("Failed to process one URL — skipped");
      }
      setYtProgress((p) => ({ ...p, done: p.done + 1 }));
    }

    setYtProgress({ done: 0, total: 0 });
    return successCount;
  }

  // ── YouTube URL processing ───────────────────────────────────────────────────

  async function processYoutubeUrls() {
    const urls = parseYoutubeUrls(youtubeInput);
    if (!urls.length) { toast.error("No valid YouTube URLs found"); return; }
    if (urls.length > 30) { toast.error("Maximum 30 URLs at a time"); return; }

    setYtProcessing(true);
    const successCount = await processUrlBatch(urls);
    setYtProcessing(false);

    if (successCount > 0) {
      setYoutubeInput("");
      toast.success(`${pluralize(successCount, "exercise")} generated from YouTube`);
    }
  }

  // ── Playlist processing ──────────────────────────────────────────────────────

  async function fetchPlaylist() {
    if (!playlistUrl.trim()) { toast.error("Enter a playlist URL"); return; }
    if (!isYouTubePlaylistUrl(playlistUrl)) { toast.error("That doesn't look like a YouTube playlist URL"); return; }

    setPlaylistLoading(true);
    setPlaylistVideos([]);
    setSelectedVideoIds(new Set());

    try {
      const res = await fetch(`/api/youtube/playlist-videos?url=${encodeURIComponent(playlistUrl)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error ?? "Failed to fetch playlist");
        return;
      }
      const { videos, total } = await res.json();
      setPlaylistVideos(videos);
      setSelectedVideoIds(new Set((videos as PlaylistVideo[]).map((v) => v.videoId)));
      if (total === 200) {
        toast.info("Showing first 200 videos — deselect any you don't want before generating");
      } else {
        toast.success(`Found ${pluralize(total, "video")} in playlist`);
      }
    } catch {
      toast.error("Failed to fetch playlist — check the URL and try again");
    } finally {
      setPlaylistLoading(false);
    }
  }

  function toggleVideoSelection(videoId: string) {
    setSelectedVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function selectAllVideos() {
    setSelectedVideoIds(new Set(playlistVideos.map((v) => v.videoId)));
  }

  function deselectAllVideos() {
    setSelectedVideoIds(new Set());
  }

  async function processPlaylistSelection() {
    const selected = playlistVideos.filter((v) => selectedVideoIds.has(v.videoId));
    if (!selected.length) { toast.error("Select at least one video"); return; }
    if (selected.length > 30) { toast.error("Select at most 30 videos at a time"); return; }

    setYtProcessing(true);
    const urls = selected.map((v) => v.videoUrl);
    const successCount = await processUrlBatch(urls);
    setYtProcessing(false);

    if (successCount > 0) {
      toast.success(`${pluralize(successCount, "exercise")} generated from playlist`);
      setPlaylistVideos([]);
      setSelectedVideoIds(new Set());
      setPlaylistUrl("");
    }
  }

  // ── Search processing ────────────────────────────────────────────────────────

  async function runSearch() {
    if (!searchQuery.trim()) { toast.error("Enter a search term"); return; }

    setSearchLoading(true);
    setSearchVideos([]);
    setSelectedSearchVideoIds(new Set());

    try {
      const res = await fetch(`/api/youtube/search-videos?q=${encodeURIComponent(searchQuery)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error ?? "Search failed");
        return;
      }
      const { videos, total } = await res.json();
      setSearchVideos(videos);
      // Unlike playlists (already curated by the trainer), raw search results
      // are noisy — nothing is pre-selected; the trainer picks deliberately.
      if (total === 0) {
        toast.info("No videos found — try different search terms");
      } else {
        toast.success(`Found ${pluralize(total, "video")} — select the ones to import`);
      }
    } catch {
      toast.error("Search failed — try again");
    } finally {
      setSearchLoading(false);
    }
  }

  function toggleSearchVideoSelection(videoId: string) {
    setSelectedSearchVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function selectAllSearchVideos() {
    setSelectedSearchVideoIds(new Set(searchVideos.map((v) => v.videoId)));
  }

  function deselectAllSearchVideos() {
    setSelectedSearchVideoIds(new Set());
  }

  async function processSearchSelection() {
    const selected = searchVideos.filter((v) => selectedSearchVideoIds.has(v.videoId));
    if (!selected.length) { toast.error("Select at least one video"); return; }
    if (selected.length > 30) { toast.error("Select at most 30 videos at a time"); return; }

    setYtProcessing(true);
    const urls = selected.map((v) => v.videoUrl);
    const successCount = await processUrlBatch(urls);
    setYtProcessing(false);

    if (successCount > 0) {
      toast.success(`${pluralize(successCount, "exercise")} generated from search`);
      setSearchVideos([]);
      setSelectedSearchVideoIds(new Set());
      setSearchQuery("");
    }
  }

  // ── Row helpers ─────────────────────────────────────────────────────────────

  function updateRow(rowId: string, patch: Partial<ExerciseRow>) {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  }

  function removeRow(rowId: string) {
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
  }

  function removeAllDuplicates() {
    const ids = new Set(Object.keys(conflicts));
    setRows((prev) => prev.filter((r) => !ids.has(r.rowId)));
    setConflicts({});
    toast.success(`Removed ${pluralize(ids.size, "duplicate")}`);
  }

  function jumpToFirstDuplicate() {
    const first = rows.find((r) => conflicts[r.rowId]);
    if (first) document.getElementById(`exercise-row-${first.rowId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function toggleBodyRegion(rowId: string, region: string) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        const has = r.bodyRegion.includes(region);
        return { ...r, bodyRegion: has ? r.bodyRegion.filter((v) => v !== region) : [...r.bodyRegion, region] };
      })
    );
  }

  async function generateMetadata(rowId: string) {
    const row = rows.find((r) => r.rowId === rowId);
    if (!row?.name.trim()) { toast.error("Enter an exercise name first"); return; }
    updateRow(rowId, { aiStatus: "loading" });
    try {
      const res = await fetch("/api/ai/generate-exercise-metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: row.name, contexts: exerciseContexts }),
      });
      if (!res.ok) throw new Error();
      const { data: d } = await res.json();
      updateRow(rowId, {
        aiStatus: "done",
        description: d.description ?? "",
        instructions: d.instructions ?? "",
        bodyRegion: d.bodyRegion ?? [],
        difficultyLevel: d.difficultyLevel ?? "",
        exercisePhases: d.exercisePhases ?? [],
        musclesTargeted: d.musclesTargeted ?? [],
        equipmentRequired: d.equipmentRequired ?? [],
        contraindications: (d.contraindications ?? []).join(", "),
        commonMistakes: d.commonMistakes ?? "",
        defaultSets: String(d.defaultSets ?? 3),
        defaultReps: String(d.defaultReps ?? 10),
        isAssessment: d.isAssessment ?? false,
      });
      toast.success(`Metadata generated for "${row.name}"`);
    } catch {
      updateRow(rowId, { aiStatus: "error" });
      toast.error("AI generation failed — try again");
    }
  }

  // ── Publish ─────────────────────────────────────────────────────────────────

  // A duplicate row can't publish however complete it is, so it isn't "ready".
  const isComplete = (r: ExerciseRow) => Boolean(r.name.trim() && r.bodyRegion.length > 0 && r.difficultyLevel);
  const readyCount = rows.filter((r) => isComplete(r) && !conflicts[r.rowId]).length;
  const duplicateCount = rows.filter((r) => conflicts[r.rowId]).length;

  async function handlePublish() {
    const ready = rows.filter(isComplete);
    if (!ready.length) { toast.error("Each exercise needs a name, body region, and difficulty"); return; }
    if (duplicateCount > 0) { jumpToFirstDuplicate(); toast.error("Remove the duplicates before publishing"); return; }
    setPublishing(true);
    const payload: BulkExerciseInput[] = ready.map((r) => ({
      name: r.name.trim(),
      description: r.description || undefined,
      instructions: r.instructions || undefined,
      bodyRegion: r.bodyRegion,
      difficultyLevel: r.difficultyLevel,
      exercisePhases: r.exercisePhases,
      isAssessment: r.isAssessment,
      musclesTargeted: r.musclesTargeted,
      equipmentRequired: r.equipmentRequired,
      contraindications: r.contraindications.split(",").map((s) => s.trim()).filter(Boolean),
      commonMistakes: r.commonMistakes || undefined,
      defaultSets: parseInt(r.defaultSets) || undefined,
      defaultReps: parseInt(r.defaultReps) || undefined,
      videoUrl: r.videoUrl || undefined,
      imageUrl: r.imageUrl || undefined,
    }));
    const result = await bulkCreateExercisesAction(payload, { universal });
    setPublishing(false);
    if (result.success) {
      toast.success(`${pluralize(result.count, "exercise")} added to library`);
      router.push(universal ? "/admin/exercises" : "/exercises");
    } else {
      toast.error(result.error);
      if ("conflicts" in result && result.conflicts) {
        const found = conflictsByRowId(ready, result.conflicts);
        setConflicts(found);
        const first = ready.find((r) => found[r.rowId]);
        if (first) {
          requestAnimationFrame(() =>
            document.getElementById(`exercise-row-${first.rowId}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
          );
        }
      }
    }
  }

  // ── Derived ─────────────────────────────────────────────────────────────────

  const ytUrls = parseYoutubeUrls(youtubeInput);
  const ytProgressPct = ytProgress.total > 0 ? Math.round((ytProgress.done / ytProgress.total) * 100) : 0;
  const selectedCount = selectedVideoIds.size;
  const searchSelectedCount = selectedSearchVideoIds.size;
  const playlistSelectableVideos: SelectableVideo[] = playlistVideos.map((v) => ({
    videoId: v.videoId,
    title: v.title,
    subtitle: `#${v.position + 1}`,
    thumbnailUrl: v.thumbnailUrl,
    videoUrl: v.videoUrl,
  }));
  const searchSelectableVideos: SelectableVideo[] = searchVideos.map((v) => ({
    videoId: v.videoId,
    title: v.title,
    subtitle: v.channelTitle,
    thumbnailUrl: v.thumbnailUrl,
    videoUrl: v.videoUrl,
  }));

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col gap-6">

      {/* ── Mode tabs ── */}
      <div className="flex gap-1 rounded-xl border border-border bg-surface-muted p-1">
        <button
          type="button"
          onClick={() => setMode("youtube")}
          className={[
            "flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2.5 text-sm font-medium transition-colors sm:px-4",
            mode === "youtube"
              ? "bg-background shadow-sm text-foreground"
              : "text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          <Youtube className="size-4 max-sm:hidden" />
          Paste links
        </button>
        <button
          type="button"
          onClick={() => setMode("playlist")}
          className={[
            "flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2.5 text-sm font-medium transition-colors sm:px-4",
            mode === "playlist"
              ? "bg-background shadow-sm text-foreground"
              : "text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          <ListVideo className="size-4 max-sm:hidden" />
          Playlist
        </button>
        <button
          type="button"
          onClick={() => setMode("search")}
          className={[
            "flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2.5 text-sm font-medium transition-colors sm:px-4",
            mode === "search"
              ? "bg-background shadow-sm text-foreground"
              : "text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          <Search className="size-4 max-sm:hidden" />
          Search YouTube
        </button>
      </div>

      {/* ── Exercise Context ── */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-muted p-4 md:flex-row md:items-center md:justify-between">
        <div className="md:max-w-xs">
          <p className="text-sm font-medium">Exercise context</p>
          <p className="text-xs text-muted-foreground">
            Who are these exercises for? Select one or both. {describeExerciseContexts(exerciseContexts)}
          </p>
        </div>
        <ExerciseContextSelector
          value={exerciseContexts}
          onChange={setExerciseContexts}
          className="w-full md:w-auto md:min-w-md"
        />
      </div>

      {/* ── YouTube URLs panel ── */}
      {mode === "youtube" && (
        <div className="space-y-4">
          <div className="rounded-xl bg-card shadow-xs ring-1 ring-border">
            <div className="border-b px-5 py-4">
              <p className="font-medium">Paste YouTube links</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                One link per line — AI will fetch each video&apos;s title and generate professional exercise metadata automatically.
              </p>
            </div>
            <div className="p-4 space-y-3">
              <Textarea
                placeholder={`https://www.youtube.com/watch?v=abc123\nhttps://youtu.be/def456\nhttps://www.youtube.com/watch?v=ghi789`}
                value={youtubeInput}
                onChange={(e) => setYoutubeInput(e.target.value)}
                rows={6}
                className="font-mono text-base resize-none sm:text-sm"
                disabled={ytProcessing}
              />

              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  {ytUrls.length > 0
                    ? <span className="text-foreground font-medium">{pluralize(ytUrls.length, "valid YouTube URL")} detected</span>
                    : "Paste YouTube links above"
                  }
                </p>
                <Button
                  onClick={processYoutubeUrls}
                  disabled={ytUrls.length === 0 || ytProcessing}
                >
                  {ytProcessing
                    ? <Loader2 className="mr-2 size-4 animate-spin" />
                    : <Sparkles className="mr-2 size-4" />
                  }
                  {ytProcessing
                    ? `Processing ${ytProgress.done + 1} of ${ytProgress.total}…`
                    : ytUrls.length > 0 ? `Generate ${pluralize(ytUrls.length, "exercise")}` : "Generate exercises"
                  }
                </Button>
              </div>

              {ytProcessing && (
                <div className="space-y-1">
                  <Progress value={ytProgressPct} className="h-1.5" />
                  <p className="text-xs text-muted-foreground">
                    AI is analyzing each video and generating exercise metadata… this takes a few seconds per video.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft px-4 py-3 text-sm text-warning-foreground">
            <Youtube className="mt-0.5 size-4 shrink-0" />
            <p>
              Works best with exercise-specific YouTube videos — the video title is used to generate the exercise name and all clinical details. Videos like &ldquo;Seated Knee Extension — Senior Physical Therapy&rdquo; produce excellent results.
            </p>
          </div>
        </div>
      )}

      {/* ── Playlist panel ── */}
      {mode === "playlist" && (
        <div className="space-y-4">
          <div className="rounded-xl bg-card shadow-xs ring-1 ring-border">
            <div className="border-b px-5 py-4">
              <p className="font-medium">Import a YouTube playlist</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Paste a playlist URL — all videos will be fetched so you can select which ones to turn into exercises.
              </p>
            </div>
            <div className="p-4 space-y-3">
              <div className="flex gap-2">
                <Input
                  placeholder="https://www.youtube.com/playlist?list=PLxxxxxxxx"
                  value={playlistUrl}
                  onChange={(e) => {
                    setPlaylistUrl(e.target.value);
                    if (playlistVideos.length) {
                      setPlaylistVideos([]);
                      setSelectedVideoIds(new Set());
                    }
                  }}
                  className="font-mono text-base sm:text-sm"
                  disabled={playlistLoading || ytProcessing}
                />
                <Button
                  onClick={fetchPlaylist}
                  disabled={!playlistUrl.trim() || playlistLoading || ytProcessing}
                  variant="outline"
                >
                  {playlistLoading
                    ? <Loader2 className="mr-2 size-4 animate-spin" />
                    : <ListVideo className="mr-2 size-4" />
                  }
                  {playlistLoading ? "Fetching…" : "Fetch videos"}
                </Button>
              </div>

              {/* Video selection grid */}
              {playlistVideos.length > 0 && (
                <div className="space-y-3">
                  <VideoSelectionGrid
                    videos={playlistSelectableVideos}
                    selectedIds={selectedVideoIds}
                    onToggle={toggleVideoSelection}
                    onSelectAll={selectAllVideos}
                    onDeselectAll={deselectAllVideos}
                    maxSelectable={30}
                    disabled={ytProcessing}
                  />

                  {ytProcessing && (
                    <div className="space-y-1">
                      <Progress value={ytProgressPct} className="h-1.5" />
                      <p className="text-xs text-muted-foreground">
                        AI is analyzing each video and generating exercise metadata… this takes a few seconds per video.
                        {ytProgress.total > 0 && ` (${ytProgress.done} of ${ytProgress.total})`}
                      </p>
                    </div>
                  )}

                  <Button
                    onClick={processPlaylistSelection}
                    disabled={selectedCount === 0 || selectedCount > 30 || ytProcessing}
                    className="w-full"
                  >
                    {ytProcessing
                      ? <Loader2 className="mr-2 size-4 animate-spin" />
                      : <Sparkles className="mr-2 size-4" />
                    }
                    {ytProcessing
                      ? `Processing ${ytProgress.done + 1} of ${ytProgress.total}…`
                      : selectedCount > 0 ? `Generate ${pluralize(selectedCount, "exercise")}` : "Generate exercises"
                    }
                  </Button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-info-border bg-info-soft px-4 py-3 text-sm text-info-foreground">
            <ListVideo className="mt-0.5 size-4 shrink-0" />
            <p>
              Playlists can contain up to 200 videos. Use the checkboxes to select which videos to import — AI will generate full metadata for each selected video.
            </p>
          </div>
        </div>
      )}

      {/* ── Search panel ── */}
      {mode === "search" && (
        <div className="space-y-4">
          <div className="rounded-xl bg-card shadow-xs ring-1 ring-border">
            <div className="border-b px-5 py-4">
              <p className="font-medium">Search YouTube for exercises</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Describe a niche or goal — we&apos;ll search YouTube for candidate videos so you can pick which ones to turn into exercises.
              </p>
            </div>
            <div className="p-4 space-y-3">
              <div className="flex gap-2">
                <Input
                  placeholder="e.g. marathon runner strength exercises"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } }}
                  className="text-base sm:text-sm"
                  disabled={searchLoading || ytProcessing}
                />
                <Button
                  onClick={runSearch}
                  disabled={!searchQuery.trim() || searchLoading || ytProcessing}
                  variant="outline"
                >
                  {searchLoading
                    ? <Loader2 className="mr-2 size-4 animate-spin" />
                    : <Search className="mr-2 size-4" />
                  }
                  {searchLoading ? "Searching…" : "Search"}
                </Button>
              </div>

              {/* Video selection grid */}
              {searchVideos.length > 0 && (
                <div className="space-y-3">
                  <VideoSelectionGrid
                    videos={searchSelectableVideos}
                    selectedIds={selectedSearchVideoIds}
                    onToggle={toggleSearchVideoSelection}
                    onSelectAll={selectAllSearchVideos}
                    onDeselectAll={deselectAllSearchVideos}
                    maxSelectable={30}
                    disabled={ytProcessing}
                  />

                  {ytProcessing && (
                    <div className="space-y-1">
                      <Progress value={ytProgressPct} className="h-1.5" />
                      <p className="text-xs text-muted-foreground">
                        AI is analyzing each video and generating metadata… this takes a few seconds per video.
                        {ytProgress.total > 0 && ` (${ytProgress.done} of ${ytProgress.total})`}
                      </p>
                    </div>
                  )}

                  <Button
                    onClick={processSearchSelection}
                    disabled={searchSelectedCount === 0 || searchSelectedCount > 30 || ytProcessing}
                    className="w-full"
                  >
                    {ytProcessing
                      ? <Loader2 className="mr-2 size-4 animate-spin" />
                      : <Sparkles className="mr-2 size-4" />
                    }
                    {ytProcessing
                      ? `Processing ${ytProgress.done + 1} of ${ytProgress.total}…`
                      : searchSelectedCount > 0 ? `Generate ${pluralize(searchSelectedCount, "exercise")}` : "Generate exercises"
                    }
                  </Button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft px-4 py-3 text-sm text-warning-foreground">
            <Search className="mt-0.5 size-4 shrink-0" />
            <p>
              Search results aren&apos;t curated — expect some irrelevant videos mixed in (vlogs, interviews, nutrition content). Nothing is pre-selected; review titles and channels before checking the ones worth importing.
            </p>
          </div>
        </div>
      )}

      {/* ── Exercise cards ── */}
      {rows.length > 0 && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold">
                Review and edit — {pluralize(rows.length, "exercise")}
              </h3>
              <p className="text-sm text-muted-foreground">
                AI-filled fields are editable. At minimum each exercise needs a name, body region, and difficulty.
              </p>
            </div>
          </div>

          {duplicateCount > 0 && (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-xl border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger-foreground sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <p>
                  <span className="font-semibold">
                    {pluralize(duplicateCount, "duplicate")} found.
                  </span>{" "}
                  {duplicateCount === 1 ? "It's" : "They're"} already in your library or repeated in this list. Remove {duplicateCount === 1 ? "it" : "them"} to publish.
                </p>
              </div>
              <div className="flex gap-2 *:flex-1 sm:*:flex-none">
                <Button variant="outline" size="sm" onClick={jumpToFirstDuplicate}>Jump to first</Button>
                <Button variant="destructive" size="sm" onClick={removeAllDuplicates}>
                  <Trash2 className="mr-1.5 size-3.5" />
                  Remove all duplicates
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {rows.map((row, index) => (
              <ExerciseRowCard
                key={row.rowId}
                row={row}
                index={index}
                conflicts={conflicts[row.rowId]?.map((c) => describeRowConflict(c, rows))}
                onUpdate={(patch) => updateRow(row.rowId, patch)}
                onRemove={() => removeRow(row.rowId)}
                onGenerate={() => generateMetadata(row.rowId)}
                onToggleBodyRegion={(region) => toggleBodyRegion(row.rowId, region)}
              />
            ))}
          </div>

          {/* Sticky publish bar. Sticky offsets are measured inside <main>'s
              padding, which already clears the phone tab bar. */}
          <div className="sticky bottom-4 z-10">
            <div className="flex flex-col gap-3 rounded-xl bg-card px-4 py-3 shadow-lg ring-1 ring-border sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <p className="font-semibold">
                  {readyCount} of {rows.length} ready to publish
                </p>
                {duplicateCount > 0 ? (
                  <p className="text-xs text-danger-foreground">
                    Remove {pluralize(duplicateCount, "duplicate")} to publish
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Needs name + body region + difficulty
                  </p>
                )}
              </div>
              <div className="flex gap-2 *:flex-1 sm:*:flex-none">
                <Button variant="outline" onClick={() => router.back()} disabled={publishing}>Cancel</Button>
                <Button onClick={handlePublish} disabled={publishing || readyCount === 0 || ytProcessing || duplicateCount > 0}>
                  {publishing
                    ? <Loader2 className="mr-2 size-4 animate-spin" />
                    : <CheckCircle2 className="mr-2 size-4" />
                  }
                  {readyCount > 0 ? `Publish ${pluralize(readyCount, "exercise")}` : "Publish exercises"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Row card ────────────────────────────────────────────────────────────────

interface RowProps {
  row: ExerciseRow;
  index: number;
  /** Duplicate messages for this row; non-empty marks the row as a duplicate. */
  conflicts?: string[];
  onUpdate: (patch: Partial<ExerciseRow>) => void;
  onRemove: () => void;
  onGenerate: () => void;
  onToggleBodyRegion: (region: string) => void;
}

export function ExerciseRowCard({ row, index, conflicts, onUpdate, onRemove, onGenerate, onToggleBodyRegion }: RowProps) {
  const isReady = !!(row.name.trim() && row.bodyRegion.length > 0 && row.difficultyLevel);
  const isYT = isYouTubeUrl(row.videoUrl);
  const isDuplicate = !!conflicts?.length;

  return (
    <div
      id={`exercise-row-${row.rowId}`}
      className={`scroll-mt-24 rounded-xl bg-card shadow-xs ring-1 ring-border transition-colors ${
        isDuplicate ? "ring-2 ring-danger" : isReady ? "ring-success-border" : ""
      }`}
    >
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
          {index + 1}
        </span>
        {isYT ? (
          <Youtube className="size-4 shrink-0 text-danger" />
        ) : (
          <Video className="size-4 shrink-0 text-muted-foreground" />
        )}
        <p className="flex-1 truncate text-sm text-muted-foreground">{row.videoFileName || row.videoUrl}</p>
        {isDuplicate ? (
          <StatusBadge status="DUPLICATE" label="Duplicate" role="danger" dot={false} size="sm" />
        ) : (
          isReady && <CheckCircle2 className="size-4 shrink-0 text-success" />
        )}
        {row.isAssessment && (
          <StatusBadge status="ASSESSMENT" label="Assessment" role="brand" dot={false} size="sm" />
        )}
        {row.aiStatus === "done" && (
          <StatusBadge status="AI_FILLED" label="AI filled" role="brand" dot={false} size="sm" />
        )}
        {row.aiStatus === "error" && (
          <StatusBadge status="RETRY_AI" label="Retry AI" role="danger" dot={false} size="sm" />
        )}
        <button
          type="button"
          onClick={() => onUpdate({ expanded: !row.expanded })}
          className="rounded p-2 text-muted-foreground hover:text-foreground sm:p-1"
          aria-label={row.expanded ? "Collapse row" : "Expand row"}
        >
          {row.expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="rounded p-2 text-muted-foreground hover:text-destructive sm:p-1"
          aria-label="Remove row"
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      {isDuplicate && (
        <div className="flex items-center gap-3 border-t border-danger-border bg-danger-soft px-4 py-2.5 text-sm text-danger-foreground">
          <TriangleAlert className="size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            {conflicts!.map((message) => <p key={message}>{message}</p>)}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onRemove} className="shrink-0">
            Remove
          </Button>
        </div>
      )}

      {/* Name + AI button */}
      <div className="flex gap-2 border-t px-4 py-3">
        <Input
          placeholder="Exercise name"
          value={row.name}
          onChange={(e) => onUpdate({ name: e.target.value })}
          className="flex-1"
        />
        <Button
          type="button"
          variant="outline"
          data-state={row.aiStatus === "done" ? "on" : "off"}
          onClick={onGenerate}
          disabled={row.aiStatus === "loading" || !row.name.trim()}
          className="shrink-0"
        >
          {row.aiStatus === "loading"
            ? <Loader2 className="mr-2 size-4 animate-spin" />
            : <Sparkles className="mr-2 size-4" />}
          {row.aiStatus === "loading" ? "Generating…" : row.aiStatus === "done" ? "Regenerate" : "AI Generate"}
        </Button>
      </div>

      {/* Expanded fields */}
      {row.expanded && (
        <div className="space-y-4 border-t px-4 pb-5 pt-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Body Region *</Label>
            <div className="flex flex-wrap gap-1.5">
              {BODY_REGIONS.map((r) => {
                const active = row.bodyRegion.includes(r.value);
                return (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => onToggleBodyRegion(r.value)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:border-primary/60 hover:text-foreground"
                    }`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Difficulty *</Label>
              <Select
                items={DIFFICULTY_ITEMS}
                value={row.difficultyLevel || null}
                onValueChange={(v) => onUpdate({ difficultyLevel: v ?? "" })}
              >
                <SelectTrigger aria-label="Difficulty">
                  <SelectValue placeholder="Select…" />
                </SelectTrigger>
                <SelectContent>
                  {DIFFICULTY_LEVELS.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-3">
              <Label className="text-xs font-medium">Phase(s)</Label>
              <div className="flex flex-wrap gap-1.5">
                {EXERCISE_PHASES.map((p) => {
                  const active = row.exercisePhases.includes(p.value);
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => onUpdate({
                        exercisePhases: active
                          ? row.exercisePhases.filter((v) => v !== p.value)
                          : [...row.exercisePhases, p.value],
                      })}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background text-muted-foreground border-border hover:border-primary/60 hover:text-foreground"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Assessment exercise toggle */}
          <div className="flex items-start gap-3 rounded-lg border border-info-border bg-info-soft p-3">
            <Checkbox
              id={`isAssessment-${row.rowId}`}
              checked={row.isAssessment}
              onCheckedChange={(checked) => onUpdate({ isAssessment: checked === true })}
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <Label htmlFor={`isAssessment-${row.rowId}`} className="flex items-center gap-1.5 text-xs font-medium">
                <ClipboardCheck className="size-3.5 text-info" />
                Assessment exercise
              </Label>
              <p className="text-xs text-muted-foreground">
                Evaluates a client (e.g. a movement screen or timed test) rather than trains them —
                excluded from AI-generated programs and the add-exercise picker.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Sets</Label>
              <Input type="number" min={1} max={10} value={row.defaultSets} onChange={(e) => onUpdate({ defaultSets: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Reps</Label>
              <Input type="number" min={1} max={60} value={row.defaultReps} onChange={(e) => onUpdate({ defaultReps: e.target.value })} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Description</Label>
            <Textarea rows={2} value={row.description} onChange={(e) => onUpdate({ description: e.target.value })} placeholder="Clinical description" />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Instructions</Label>
            <Textarea rows={3} value={row.instructions} onChange={(e) => onUpdate({ instructions: e.target.value })} placeholder="Step-by-step client instructions" />
          </div>

          <MuscleGroupChips
            compact
            value={musclesToGroups(row.musclesTargeted)}
            onChange={(groups) => onUpdate({ musclesTargeted: applyMuscleGroupSelection(row.musclesTargeted, groups) })}
          />

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Equipment required</Label>
            {/* An exercise lists what it needs (empty = bodyweight), so no setups here. */}
            <EquipmentPicker
              value={row.equipmentRequired}
              showSetups={false}
              allowSave={false}
              onChange={(equipmentRequired) => onUpdate({ equipmentRequired })}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Contraindications <span className="font-normal text-muted-foreground">(comma separated)</span></Label>
            <Input value={row.contraindications} onChange={(e) => onUpdate({ contraindications: e.target.value })} placeholder="e.g. Acute knee injury, Recent hip replacement" />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Common mistakes</Label>
            <Textarea rows={2} value={row.commonMistakes} onChange={(e) => onUpdate({ commonMistakes: e.target.value })} placeholder="Frequent form errors and corrections" />
          </div>
        </div>
      )}
    </div>
  );
}
