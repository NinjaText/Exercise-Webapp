import { ExerciseCard } from "@/components/exercises/exercise-card";
import type { getExercisesPage } from "@/lib/services/exercise.service";

type ExerciseListItem = Awaited<ReturnType<typeof getExercisesPage>>["exercises"][number];

interface ExerciseGridProps {
  exercises: ExerciseListItem[];
  favoriteIds: Set<string>;
  /**
   * Who may edit: a super admin edits anything; a trainer only their own
   * organization's exercises (Universal ones are admin-curated). Mirrors the
   * guard on /exercises/[id]/edit, so the card never offers an Edit that
   * would just redirect back.
   */
  canEdit: { isSuperAdmin: boolean; organizationId?: string | null };
}

export function canEditExercise(
  exercise: Pick<ExerciseListItem, "source" | "organizationId">,
  canEdit: ExerciseGridProps["canEdit"]
): boolean {
  if (canEdit.isSuperAdmin) return true;
  return (
    exercise.source === "ORGANIZATION" &&
    !!canEdit.organizationId &&
    exercise.organizationId === canEdit.organizationId
  );
}

export function ExerciseGrid({ exercises, favoriteIds, canEdit }: ExerciseGridProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {exercises.map((exercise) => (
        <ExerciseCard
          key={exercise.id}
          id={exercise.id}
          name={exercise.name}
          bodyRegion={exercise.bodyRegion}
          difficultyLevel={exercise.difficultyLevel}
          exercisePhases={exercise.exercisePhases}
          equipmentRequired={exercise.equipmentRequired}
          description={exercise.description}
          imageUrl={exercise.imageUrl}
          videoUrl={exercise.videoUrl}
          isActive={exercise.isActive}
          isTrainer={canEditExercise(exercise, canEdit)}
          isFavorite={favoriteIds.has(exercise.id)}
        />
      ))}
    </div>
  );
}
