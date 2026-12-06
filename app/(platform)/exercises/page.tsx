import { Suspense } from "react";
import { auth } from "@clerk/nextjs/server";
import { isSuperAdmin, requireRole } from "@/lib/current-user";
import { getExercisesPage, getDistinctEquipment, getFavoriteExerciseIds } from "@/lib/services/exercise.service";
import { ExerciseGrid } from "@/components/exercises/exercise-grid";
import { canonicalEquipmentList, rawEquipmentValuesFor } from "@/lib/utils/equipment-vocabulary";
import { ExerciseFilters } from "@/components/exercises/exercise-filters";
import { ExerciseToolbarSelects } from "@/components/exercises/exercise-toolbar-selects";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { PageToolbar } from "@/components/shared/page-toolbar";
import { EmptyState } from "@/components/shared/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Dumbbell, Plus, Upload } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { expandMuscleGroups } from "@/lib/utils/constants";
import type { BodyRegion, DifficultyLevel, ExercisePhase, ExerciseSource } from "@prisma/client";
import { pluralize } from "@/lib/utils/formatting";

const PAGE_SIZE = 24;

interface Props {
  searchParams: Promise<{
    search?: string;
    bodyRegion?: string;
    difficultyLevel?: string;
    exercisePhase?: string;
    muscleGroup?: string;
    equipment?: string;
    source?: string;
    kind?: string;
    hasVideo?: string;
    favorite?: string;
    sort?: string;
    page?: string;
  }>;
}

export default async function ExercisesPage({ searchParams }: Props) {
  const [user, { orgId: sessionOrgId }, admin] = await Promise.all([
    requireRole("TRAINER"),
    auth(),
    isSuperAdmin(),
  ]);
  const params = await searchParams;
  const activeSource = params.source === "ORGANIZATION" ? "ORGANIZATION" : "UNIVERSAL";
  const activeKind = params.kind === "assessment" ? "assessment" : "training";
  const sort = params.sort === "name_desc" ? "name_desc" : "name_asc";
  const page = Math.max(1, parseInt(params.page ?? "1", 10) || 1);

  // DB org first (a session can be switched to another org the user belongs to); session org covers accounts created before orgs were set up
  const organizationOrgId = user.clerkOrgId ?? sessionOrgId ?? undefined;

  const exercisePhases = params.exercisePhase
    ? (params.exercisePhase.split(",").filter(Boolean) as ExercisePhase[])
    : undefined;
  const bodyRegions = params.bodyRegion
    ? (params.bodyRegion.split(",").filter(Boolean) as BodyRegion[])
    : undefined;
  const muscleGroupCodes = params.muscleGroup
    ? params.muscleGroup.split(",").filter(Boolean)
    : undefined;
  const muscleGroups = muscleGroupCodes?.length
    ? expandMuscleGroups(muscleGroupCodes)
    : undefined;
  const difficultyLevels = params.difficultyLevel
    ? (params.difficultyLevel.split(",").filter(Boolean) as DifficultyLevel[])
    : undefined;
  const selectedEquipment = params.equipment
    ? params.equipment.split(",").filter(Boolean)
    : undefined;

  const [favoriteExerciseIds, rawEquipmentValues] = await Promise.all([
    getFavoriteExerciseIds(user.id),
    getDistinctEquipment(),
  ]);
  const favoriteIdSet = new Set(favoriteExerciseIds);
  // Exercise equipment is free text ("mat", "Yoga Mat", "wall (for balance)"),
  // so the filter offers canonical labels and queries every stored spelling
  // each one covers.
  const equipmentOptions = canonicalEquipmentList(rawEquipmentValues);
  const equipment = selectedEquipment?.length
    ? rawEquipmentValuesFor(selectedEquipment, rawEquipmentValues)
    : undefined;

  const { exercises, total } = await getExercisesPage(
    {
      search: params.search,
      bodyRegions,
      difficultyLevels,
      exercisePhases,
      muscleGroups,
      equipment,
      source: activeSource as ExerciseSource,
      organizationId: activeSource === "ORGANIZATION" ? organizationOrgId : undefined,
      isAssessment: activeKind === "assessment",
      hasVideo: params.hasVideo === "true",
      favoriteExerciseIds: params.favorite === "true" ? favoriteExerciseIds : undefined,
    },
    { page, pageSize: PAGE_SIZE, sort }
  );

  const baseParams = () => {
    const sp = new URLSearchParams();
    if (params.search)          sp.set("search",          params.search);
    if (params.bodyRegion)      sp.set("bodyRegion",      params.bodyRegion);
    if (params.difficultyLevel) sp.set("difficultyLevel", params.difficultyLevel);
    if (params.exercisePhase)   sp.set("exercisePhase",   params.exercisePhase);
    if (params.muscleGroup)     sp.set("muscleGroup",     params.muscleGroup);
    if (params.equipment)       sp.set("equipment",       params.equipment);
    if (params.hasVideo)        sp.set("hasVideo",        params.hasVideo);
    if (params.favorite)        sp.set("favorite",        params.favorite);
    if (sort !== "name_asc")    sp.set("sort",            sort);
    if (activeKind === "assessment") sp.set("kind", "assessment");
    return sp;
  };

  const tabUrl = (source: string) => {
    const sp = baseParams();
    sp.set("source", source);
    return `/exercises?${sp.toString()}`;
  };

  const kindUrl = (kind: "training" | "assessment") => {
    const sp = baseParams();
    sp.delete("kind");
    if (kind === "assessment") sp.set("kind", "assessment");
    sp.set("source", activeSource);
    return `/exercises?${sp.toString()}`;
  };

  const sortUrl = (nextSort: "name_asc" | "name_desc") => {
    const sp = baseParams();
    sp.delete("sort");
    if (nextSort !== "name_asc") sp.set("sort", nextSort);
    sp.set("source", activeSource);
    return `/exercises?${sp.toString()}`;
  };

  const pageUrl = (nextPage: number) => {
    const sp = baseParams();
    sp.set("source", activeSource);
    if (nextPage > 1) sp.set("page", String(nextPage));
    return `/exercises?${sp.toString()}`;
  };

  const kindTabs = (
    <div className="flex gap-1">
      {(["training", "assessment"] as const).map((k) => (
        <Link
          key={k}
          href={kindUrl(k)}
          aria-current={activeKind === k ? "page" : undefined}
          className={cn(
            "relative inline-flex h-9 items-center rounded-sm px-3 text-label outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
            activeKind === k
              ? "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {k === "training" ? "Training" : "Assessment"}
        </Link>
      ))}
    </div>
  );

  return (
    <PageShell>
      <PageHeader
        title="Exercises"
        description={pluralize(total, "exercise")}
        // Single-exercise creation is admin-only (/exercises/new requires a
        // super admin); trainers add their organization's exercises via Import.
        primaryAction={
          admin ? (
            <Button asChild>
              <Link href="/exercises/new">
                <Plus className="size-4" />
                New exercise
              </Link>
            </Button>
          ) : undefined
        }
        secondaryActions={
          <Button variant="outline" asChild>
            <Link href="/exercises/bulk-import">
              <Upload className="size-4" />
              Import
            </Link>
          </Button>
        }
        tabs={kindTabs}
      />

      {/* Phones: search + filters on one row, the library/sort selects on the
          next — side by side the selects squeeze the search to nothing. */}
      <PageToolbar
        className="flex-col items-stretch sm:flex-row sm:items-start"
        end={
          <ExerciseToolbarSelects
            activeSource={activeSource}
            sort={sort}
            sourceUrls={{ UNIVERSAL: tabUrl("UNIVERSAL"), ORGANIZATION: tabUrl("ORGANIZATION") }}
            sortUrls={{ name_asc: sortUrl("name_asc"), name_desc: sortUrl("name_desc") }}
          />
        }
      >
        <Suspense fallback={<Skeleton className="h-9 w-full max-w-lg" />}>
          <ExerciseFilters equipmentOptions={equipmentOptions} />
        </Suspense>
      </PageToolbar>

      {exercises.length === 0 ? (
        <EmptyState
          icon={Dumbbell}
          title="No exercises found"
          description={
            activeSource === "ORGANIZATION"
              ? "Your organization hasn't added any exercises yet."
              : "Try adjusting your filters, or add a new exercise to the library."
          }
        />
      ) : (
        <>
          <ExerciseGrid
            exercises={exercises}
            favoriteIds={favoriteIdSet}
            canEdit={{ isSuperAdmin: admin, organizationId: organizationOrgId }}
          />
          <PaginationBar page={page} pageSize={PAGE_SIZE} total={total} buildHref={pageUrl} itemLabel="exercises" />
        </>
      )}
    </PageShell>
  );
}
