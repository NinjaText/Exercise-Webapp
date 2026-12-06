"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/shared/section-card";
import { BODY_REGIONS, DIFFICULTY_LEVELS, musclesToGroups, applyMuscleGroupSelection } from "@/lib/utils/constants";
import { EquipmentPicker } from "@/components/equipment/equipment-picker";
import { updateExerciseAction, addExerciseMediaAction, deleteExerciseMediaAction } from "@/actions/exercise-actions";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Play, Trash2, X, Plus, ClipboardCheck } from "lucide-react";
import { ExerciseVideoPlayer } from "@/components/exercises/exercise-video-player";
import { MuscleGroupChips } from "@/components/exercises/muscle-group-chips";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";

const STATUS_ITEMS: Record<string, string> = {
  true: "Active — visible to AI",
  false: "Inactive — hidden from AI",
};

interface MediaItem {
  id: string;
  mediaType: string;
  url: string;
  thumbnailUrl: string | null;
  altText: string | null;
}

interface Exercise {
  id: string;
  name: string;
  description: string | null;
  bodyRegion: string[];
  musclesTargeted: string[];
  difficultyLevel: string | null;
  equipmentRequired: string[];
  contraindications: string[];
  instructions: string | null;
  videoUrl: string | null;
  imageUrl: string | null;
  isActive: boolean;
  isAssessment: boolean;
  media: MediaItem[];
}

interface Props {
  exercise: Exercise;
  /** Where to land after saving. The admin edit page passes /admin/exercises so admins stay in /admin. */
  returnHref?: string;
}

export function ExerciseEditForm({ exercise, returnHref }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  // All fields controlled — eliminates the uncontrolled warning
  const [name, setName] = useState(exercise.name);
  const [description, setDescription] = useState(exercise.description ?? "");
  const [selectedRegions, setSelectedRegions] = useState<string[]>(exercise.bodyRegion);
  const [muscleGroups, setMuscleGroups] = useState<string[]>(() => musclesToGroups(exercise.musclesTargeted));
  const [difficultyLevel, setDifficultyLevel] = useState(exercise.difficultyLevel ?? "");
  const [isActive, setIsActive] = useState(String(exercise.isActive));
  const [isAssessment, setIsAssessment] = useState(exercise.isAssessment);
  const [instructions, setInstructions] = useState(exercise.instructions ?? "");
  const [contraindications, setContraindications] = useState(
    exercise.contraindications.join(", ")
  );
  const [selectedEquipment, setSelectedEquipment] = useState<string[]>(
    exercise.equipmentRequired
  );
  const [customEquipmentInput, setCustomEquipmentInput] = useState("");
  const equipmentInputRef = useRef<HTMLInputElement>(null);
  const [videoUrl, setVideoUrl] = useState(exercise.videoUrl ?? "");
  const [imageUrl, setImageUrl] = useState(exercise.imageUrl ?? "");
  const [mediaItems, setMediaItems] = useState<MediaItem[]>(exercise.media);
  const [pendingMediaDelete, setPendingMediaDelete] = useState<MediaItem | null>(null);
  const [deletingMedia, setDeletingMedia] = useState(false);
  const [errors, setErrors] = useState<{ regions?: string; difficulty?: string }>({});
  const regionGroupRef = useRef<HTMLDivElement>(null);
  const difficultyTriggerRef = useRef<HTMLButtonElement>(null);
  const difficultyItems: Record<string, string> = Object.fromEntries(
    DIFFICULTY_LEVELS.map((d) => [d.value, d.label])
  );

  async function confirmMediaDelete() {
    if (!pendingMediaDelete) return;
    setDeletingMedia(true);
    try {
      const result = await deleteExerciseMediaAction(exercise.id, pendingMediaDelete.id);
      if (result.success) {
        setMediaItems((prev) => prev.filter((m) => m.id !== pendingMediaDelete.id));
        toast.success("Media removed");
        setPendingMediaDelete(null);
      } else {
        toast.error(result.error);
      }
    } finally {
      setDeletingMedia(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const nextErrors: { regions?: string; difficulty?: string } = {};
    if (selectedRegions.length === 0) nextErrors.regions = "Select at least one body region";
    if (!difficultyLevel) nextErrors.difficulty = "Select a difficulty level";
    setErrors(nextErrors);
    if (nextErrors.regions) {
      regionGroupRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
      return;
    }
    if (nextErrors.difficulty) {
      difficultyTriggerRef.current?.focus();
      return;
    }

    setLoading(true);

    const result = await updateExerciseAction(exercise.id, {
      name: name.trim(),
      description: description.trim() || undefined,
      bodyRegion: selectedRegions,
      musclesTargeted: applyMuscleGroupSelection(exercise.musclesTargeted, muscleGroups),
      difficultyLevel,
      equipmentRequired: selectedEquipment,
      contraindications: contraindications
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      instructions: instructions.trim() || undefined,
      videoUrl: videoUrl.trim() || undefined,
      imageUrl: imageUrl.trim() || undefined,
      isActive: isActive === "true",
      isAssessment,
    });

    setLoading(false);

    if (result.success) {
      toast.success("Exercise updated");
      router.push(returnHref ?? `/exercises/${exercise.id}`);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }


  function toggleRegion(value: string) {
    setErrors((prev) => ({ ...prev, regions: undefined }));
    setSelectedRegions((prev) =>
      prev.includes(value) ? prev.filter((r) => r !== value) : [...prev, value]
    );
  }

  function addCustomEquipment() {
    const val = customEquipmentInput.trim();
    if (!val) return;
    if (!selectedEquipment.includes(val)) {
      setSelectedEquipment((prev) => [...prev, val]);
    }
    setCustomEquipmentInput("");
    equipmentInputRef.current?.focus();
  }

  return (
    <form onSubmit={handleSubmit}>
      <SectionCard title={`Edit: ${exercise.name}`} contentClassName="flex flex-col gap-6">
          {/* Name */}
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Exercise name *</Label>
            <Input
              id="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {/* Body Region — multi-select chips */}
          <div className="flex flex-col gap-2">
            <Label>
              Body region *
              {selectedRegions.length > 0 && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {selectedRegions.length} selected
                </span>
              )}
            </Label>
            <div
              ref={regionGroupRef}
              role="group"
              aria-label="Body region"
              aria-describedby={errors.regions ? "exercise-regions-error" : undefined}
              className="flex flex-wrap gap-2"
            >
              {BODY_REGIONS.map((r) => {
                const selected = selectedRegions.includes(r.value);
                return (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => toggleRegion(r.value)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition-colors",
                      selected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:border-primary/60 hover:text-foreground"
                    )}
                  >
                    {selected && <CheckCircle2 className="size-3.5" />}
                    {r.label}
                  </button>
                );
              })}
            </div>
            {errors.regions && (
              <p id="exercise-regions-error" role="alert" className="text-caption text-danger-foreground">
                {errors.regions}
              </p>
            )}
          </div>

          <MuscleGroupChips value={muscleGroups} onChange={setMuscleGroups} />

          {/* Description */}
          <div className="flex flex-col gap-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief description"
            />
          </div>

          {/* Difficulty + Status */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="difficultyLevel">Difficulty *</Label>
              <Select
                items={difficultyItems}
                value={difficultyLevel || null}
                onValueChange={(v) => {
                  setDifficultyLevel(v ?? "");
                  setErrors((prev) => ({ ...prev, difficulty: undefined }));
                }}
              >
                <SelectTrigger
                  id="difficultyLevel"
                  ref={difficultyTriggerRef}
                  aria-invalid={!!errors.difficulty}
                  aria-describedby={errors.difficulty ? "difficultyLevel-error" : undefined}
                >
                  <SelectValue placeholder="Select difficulty" />
                </SelectTrigger>
                <SelectContent>
                  {DIFFICULTY_LEVELS.map((d) => (
                    <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.difficulty && (
                <p id="difficultyLevel-error" role="alert" className="text-caption text-danger-foreground">
                  {errors.difficulty}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="isActive">Status</Label>
              <Select items={STATUS_ITEMS} value={isActive} onValueChange={(v) => setIsActive(v ?? "true")}>
                <SelectTrigger id="isActive">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="true">{STATUS_ITEMS.true}</SelectItem>
                  <SelectItem value="false">{STATUS_ITEMS.false}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Assessment exercise toggle */}
          <div className="flex items-start gap-3 rounded-lg border border-info-border bg-info-soft p-4">
            <Checkbox
              id="isAssessment"
              checked={isAssessment}
              onCheckedChange={(checked) => setIsAssessment(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="isAssessment" className="flex items-center gap-1.5 font-medium">
                <ClipboardCheck className="size-3.5 text-info" />
                Assessment exercise
              </Label>
              <p className="text-xs text-muted-foreground">
                Used to evaluate a client (e.g. a movement screen or timed test) rather than to train
                them. Assessment exercises are excluded from AI-generated programs and the
                add-exercise picker.
              </p>
            </div>
          </div>

          {/* Equipment */}
          <div className="flex flex-col gap-3">
            <Label>Equipment required</Label>

            {/* The equipment catalogue; an exercise lists what it needs (empty = bodyweight). */}
            <EquipmentPicker
              value={selectedEquipment}
              showSetups={false}
              allowSave={false}
              onChange={(items) => setSelectedEquipment(items)}
            />

            <div className="flex gap-2">
              <Input
                ref={equipmentInputRef}
                value={customEquipmentInput}
                onChange={(e) => setCustomEquipmentInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); addCustomEquipment(); }
                }}
                placeholder="Add custom equipment..."
                className="h-10 text-base sm:h-8 sm:text-sm"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addCustomEquipment}
                className="h-8 gap-1 shrink-0"
              >
                <Plus className="size-3.5" />
                Add
              </Button>
            </div>

          </div>

          {/* Instructions */}
          <div className="flex flex-col gap-2">
            <Label htmlFor="instructions">Instructions</Label>
            <Textarea
              id="instructions"
              rows={5}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Step-by-step instructions for the client"
            />
          </div>

          {/* Contraindications */}
          <div className="flex flex-col gap-2">
            <Label htmlFor="contraindications">Contraindications (comma separated)</Label>
            <Input
              id="contraindications"
              value={contraindications}
              onChange={(e) => setContraindications(e.target.value)}
              placeholder="e.g., Knee replacement, Acute back pain"
            />
          </div>

          {/* ── VIDEO ── */}
          <div className="space-y-4 rounded-lg border border-border p-4">
            <div>
              <h3 className="font-semibold text-foreground">Video demo</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Paste a YouTube link — it plays inline in the client&apos;s plan. The <span className="font-medium text-primary">YouTube thumbnail auto-becomes the exercise image</span> if no photo is set.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="videoUrl">YouTube URL</Label>
              <Input
                id="videoUrl"
                type="url"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
              />
            </div>

            {/* Live YouTube preview */}
            {videoUrl && (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Live preview</p>
                <ExerciseVideoPlayer
                  videoUrl={videoUrl}
                  mediaItems={[]}
                  className="w-full max-w-md"
                />
              </div>
            )}

            {/* Uploaded video indicator */}
            {videoUrl && !videoUrl.includes("youtube") && !videoUrl.includes("youtu.be") && (
              <div className="flex items-center gap-2 rounded-md bg-success-soft border border-success-border px-3 py-2">
                <CheckCircle2 className="size-4 text-success shrink-0" />
                <span className="text-xs text-success-foreground truncate flex-1">{videoUrl}</span>
                <Button type="button" variant="ghost" size="icon-xs" onClick={() => setVideoUrl("")} aria-label="Clear video URL">
                  <X className="size-3.5 text-success" />
                </Button>
              </div>
            )}
          </div>

          {/* ── IMAGE ── */}
          <div className="space-y-4 rounded-lg border border-border p-4">
            <div>
              <h3 className="font-semibold text-foreground">Exercise image</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Shown as a thumbnail on exercise cards and in the PDF handout
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="imageUrl">Image URL</Label>
              <Input
                id="imageUrl"
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://example.com/exercise-photo.jpg"
              />
              <p className="text-xs text-muted-foreground">Paste any image URL from the web</p>
            </div>

            {/* Image preview using regular img (no Next.js hostname restrictions for preview) */}
            {imageUrl && (
              <div className="relative">
                <div className="relative h-40 w-full overflow-hidden rounded-lg bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imageUrl}
                    alt="Exercise preview"
                    className="size-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = "none";
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label="Clear image"
                  onClick={() => setImageUrl("")}
                  className="absolute right-2 top-2 rounded-full"
                >
                  <X className="size-3.5 text-muted-foreground" />
                </Button>
              </div>
            )}

          </div>

          {/* ── ADDITIONAL MEDIA GALLERY ── */}
          <div className="space-y-4 rounded-lg border border-border p-4">
            <div>
              <h3 className="font-semibold text-foreground">Additional media</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Add multiple photos and videos — shown in a gallery on the exercise detail page
              </p>
            </div>

            {/* Existing media items */}
            {mediaItems.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {mediaItems.map((item) => (
                  <div key={item.id} className="group relative rounded-lg overflow-hidden bg-muted">
                    {item.mediaType === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.url}
                        alt={item.altText ?? "Exercise photo"}
                        className="h-28 w-full object-cover"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                      />
                    ) : (
                      <div className="flex h-28 items-center justify-center bg-muted-foreground/10">
                        <Play className="size-8 text-white" />
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/50 px-2 py-1">
                      <span className="text-xs text-white capitalize">{item.mediaType}</span>
                      <button
                        type="button"
                        aria-label="Remove media"
                        onClick={() => setPendingMediaDelete(item)}
                        className="rounded p-0.5 text-white hover:bg-danger/80"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <p className="text-sm text-muted-foreground">To add media, paste a video or image URL in the fields above.</p>
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 border-t border-border pt-5">
            <Button type="button" variant="outline" onClick={() => router.back()}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
              Save changes
            </Button>
          </div>

      </SectionCard>

      <ConfirmDialog
        open={!!pendingMediaDelete}
        onOpenChange={(open) => !open && setPendingMediaDelete(null)}
        title={`Remove this ${pendingMediaDelete?.mediaType === "image" ? "photo" : "video"}?`}
        description="It comes off the exercise's gallery. This cannot be undone."
        confirmLabel="Remove"
        pendingLabel="Removing..."
        pending={deletingMedia}
        variant="destructive"
        onConfirm={confirmMediaDelete}
      />
    </form>
  );
}
