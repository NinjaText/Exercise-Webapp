"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SectionCard } from "@/components/shared/section-card";
import { BODY_REGIONS, DIFFICULTY_LEVELS, applyMuscleGroupSelection } from "@/lib/utils/constants";
import { EquipmentPicker } from "@/components/equipment/equipment-picker";
import { MuscleGroupChips } from "@/components/exercises/muscle-group-chips";
import { createExerciseAction } from "@/actions/exercise-actions";
import { toast } from "sonner";
import { Loader2, Plus, X, CheckCircle2, ClipboardCheck } from "lucide-react";
import { cn } from "@/lib/utils";

interface ExerciseFormProps {
  /** "universal" = the admin Add Exercise page: publishes to the Universal library and returns to /admin/exercises. */
  scope?: "organization" | "universal";
}

export function ExerciseForm({ scope = "organization" }: ExerciseFormProps) {
  const universal = scope === "universal";
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  // Multi-select body regions — first selected becomes primary bodyRegion
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [muscleGroups, setMuscleGroups] = useState<string[]>([]);

  const [selectedDifficulty, setSelectedDifficulty] = useState("");

  // Equipment: preset chips + custom typed entries
  const [selectedEquipment, setSelectedEquipment] = useState<string[]>([]);
  const [customEquipmentInput, setCustomEquipmentInput] = useState("");
  const equipmentInputRef = useRef<HTMLInputElement>(null);

  const [videoUrl, setVideoUrl] = useState("");
  const [isAssessment, setIsAssessment] = useState(false);
  const [errors, setErrors] = useState<{ regions?: string; difficulty?: string }>({});
  const regionGroupRef = useRef<HTMLDivElement>(null);
  const difficultyGroupRef = useRef<HTMLDivElement>(null);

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

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const nextErrors: { regions?: string; difficulty?: string } = {};
    if (selectedRegions.length === 0) nextErrors.regions = "Select at least one body region";
    if (!selectedDifficulty) nextErrors.difficulty = "Select a difficulty level";
    setErrors(nextErrors);
    if (nextErrors.regions || nextErrors.difficulty) {
      const group = nextErrors.regions ? regionGroupRef.current : difficultyGroupRef.current;
      group?.querySelector<HTMLButtonElement>("button")?.focus();
      return;
    }

    setLoading(true);

    const formData = new FormData(e.currentTarget);

    const result = await createExerciseAction({
      name: formData.get("name") as string,
      description: (formData.get("description") as string) || undefined,
      bodyRegion: selectedRegions,
      musclesTargeted: applyMuscleGroupSelection([], muscleGroups),
      difficultyLevel: selectedDifficulty,
      equipmentRequired: selectedEquipment,
      contraindications:
        (formData.get("contraindications") as string)
          ?.split(",")
          .map((s) => s.trim())
          .filter(Boolean) || [],
      instructions: (formData.get("instructions") as string) || undefined,
      videoUrl: videoUrl || undefined,
      isAssessment,
    }, { universal });

    setLoading(false);

    if (result.success) {
      toast.success("Exercise created");
      if (universal) {
        router.push("/admin/exercises");
        return;
      }
      const tab = result.data.source === "ORGANIZATION" ? "ORGANIZATION" : "UNIVERSAL";
      router.push(`/exercises?source=${tab}`);
    } else {
      toast.error(result.error);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <SectionCard title="New exercise" contentClassName="flex flex-col gap-6">
        {/* Name */}
        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Exercise name *</Label>
          <Input id="name" name="name" required placeholder="e.g., Wall Squat" />
        </div>

        {/* Description */}
        <div className="flex flex-col gap-2">
          <Label htmlFor="description">Description</Label>
          <Textarea
            id="description"
            name="description"
            rows={3}
            placeholder="Brief description of the exercise"
          />
        </div>

        {/* Body Regions — multi-select chips */}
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

        {/* Difficulty — chip buttons */}
        <div className="flex flex-col gap-2">
          <Label>Difficulty *</Label>
          <div
            ref={difficultyGroupRef}
            role="group"
            aria-label="Difficulty"
            aria-describedby={errors.difficulty ? "exercise-difficulty-error" : undefined}
            className="flex gap-2"
          >
            {DIFFICULTY_LEVELS.map((d) => (
              <button
                key={d.value}
                type="button"
                onClick={() => {
                  setSelectedDifficulty(d.value);
                  setErrors((prev) => ({ ...prev, difficulty: undefined }));
                }}
                className={cn(
                  "flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                  selectedDifficulty === d.value
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground border-border hover:border-muted-foreground"
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
          {errors.difficulty && (
            <p id="exercise-difficulty-error" role="alert" className="text-caption text-danger-foreground">
              {errors.difficulty}
            </p>
          )}
        </div>

        {/* Equipment — preset chips + custom input */}
        <div className="flex flex-col gap-3">
          <Label>Equipment required</Label>

          {/* The equipment catalogue; an exercise lists what it needs (empty = bodyweight). */}
          <EquipmentPicker
            value={selectedEquipment}
            showSetups={false}
            allowSave={false}
            onChange={(items) => setSelectedEquipment(items)}
          />

          {/* Custom equipment input */}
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
            name="instructions"
            rows={4}
            placeholder="Step-by-step instructions for the client"
          />
        </div>

        {/* Contraindications */}
        <div className="flex flex-col gap-2">
          <Label htmlFor="contraindications">Contraindications</Label>
          <Input
            id="contraindications"
            name="contraindications"
            placeholder="e.g., Knee replacement, Acute back pain (comma separated)"
          />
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

        {/* YouTube URL only */}
        <div className="flex flex-col gap-2">
          <Label htmlFor="videoUrl">Video demo (YouTube URL)</Label>
          <div className="relative">
            <Input
              id="videoUrl"
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className={videoUrl ? "pr-8" : ""}
            />
            {videoUrl && (
              <button
                type="button"
                onClick={() => setVideoUrl("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          {videoUrl && (
            <p className="flex items-center gap-1.5 text-xs text-success-foreground">
              <CheckCircle2 className="size-3.5" />
              YouTube URL added
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-5">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
            Create exercise
          </Button>
        </div>
      </SectionCard>
    </form>
  );
}
