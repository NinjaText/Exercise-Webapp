"use server";

import { activeCallerOnly } from "@/lib/auth/active-user";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { isSuperAdmin } from "@/lib/current-user";
import { createExerciseSchema, updateExerciseSchema } from "@/lib/validators/exercise";
import * as exerciseService from "@/lib/services/exercise.service";
import { ExerciseConflictError } from "@/lib/services/exercise-uniqueness.service";
import { logAudit, diffFields, deriveActorType, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import type { BodyRegion, DifficultyLevel, ExercisePhase } from "@prisma/client";

export async function createExerciseAction(input: {
  name: string;
  description?: string;
  bodyRegion: string[];
  musclesTargeted?: string[];
  equipmentRequired: string[];
  difficultyLevel: string;
  contraindications: string[];
  instructions?: string;
  videoUrl?: string;
  videoProvider?: string;
  imageUrl?: string;
  isAssessment?: boolean;
}, options: { universal?: boolean } = {}) {
    const { userId } = await auth();
    if (!userId) return { success: false as const, error: "Unauthorized" };

    const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
    if (!dbUser) return { success: false as const, error: "User not found" };

    // Universal is admin-curated (the admin "Add Exercise" page). A trainer
    // asking for it is refused, never silently routed to their org library.
    const universal = !!options.universal;
    if (universal) {
      if (!(await isSuperAdmin())) return { success: false as const, error: "Forbidden" };
    } else if (dbUser.role !== "TRAINER") {
      return { success: false as const, error: "Forbidden" };
    }

    const organizationOrgId = universal ? null : dbUser.clerkOrgId ?? null;
    // A trainer without an org must never fall through to the Universal library.
    if (!universal && !organizationOrgId) {
      return { success: false as const, error: "Your account isn't linked to an organization yet" };
    }

    const parsed = createExerciseSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false as const, error: parsed.error.issues[0].message };
    }

    try {
      const exercise = await exerciseService.createExercise({
        ...parsed.data,
        bodyRegion: parsed.data.bodyRegion as BodyRegion[],
        difficultyLevel: parsed.data.difficultyLevel as DifficultyLevel,
        videoUrl: parsed.data.videoUrl || undefined,
        videoProvider: parsed.data.videoProvider || undefined,
        createdById: dbUser.id,
        source: organizationOrgId ? "ORGANIZATION" : "UNIVERSAL",
        organizationId: organizationOrgId ?? undefined,
      });

      await logAudit({
        actorId: dbUser.id,
        actorType: universal ? "SUPER_ADMIN" : deriveActorType(dbUser),
        actorName: `${dbUser.firstName} ${dbUser.lastName}`,
        action: AUDIT_ACTIONS.EXERCISE_CREATED,
        targetType: "Exercise",
        targetId: exercise.id,
        targetLabel: exercise.name,
        orgId: organizationOrgId,
      });

      revalidatePath("/exercises");
      if (universal) revalidatePath("/admin/exercises");
      return { success: true as const, data: exercise };
    } catch (error) {
      if (error instanceof ExerciseConflictError) return { success: false as const, error: error.message };
      console.error("Failed to create exercise:", error);
      return { success: false as const, error: "Failed to create exercise" };
    }
}

/**
 * Who may change an exercise (edit, media): the same gate as
 * deleteExerciseAction. A super admin may change any exercise; a trainer only
 * their own organization's, and never a UNIVERSAL one. Returns the exercise
 * row (for the audit diff) or the error to return.
 */
// Org scope is always the DB user's clerkOrgId, never the Clerk session org:
// a user can still hold a membership (e.g. as a former client) in an org whose
// library they must not touch.
async function authorizeExerciseChange(
  exerciseId: string,
  dbUser: { id: string; role: "TRAINER" | "CLIENT"; clerkOrgId: string | null }
) {
  const exercise = await prisma.exercise.findUnique({ where: { id: exerciseId } });
  if (!exercise) return { error: "Exercise not found" as const };

  const superAdmin = await isSuperAdmin();
  if (!superAdmin) {
    if (dbUser.role !== "TRAINER") return { error: "Forbidden" as const };
    const organizationOrgId = dbUser.clerkOrgId ?? null;
    if (exercise.source === "UNIVERSAL") {
      return { error: "Universal exercises can only be edited by admins" as const };
    }
    if (exercise.source === "ORGANIZATION" && exercise.organizationId !== organizationOrgId) {
      return { error: "You can only edit your organization's exercises" as const };
    }
  }
  return { exercise, superAdmin };
}

export async function updateExerciseAction(
  exerciseId: string,
  input: Record<string, unknown>
) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  const parsed = updateExerciseSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0].message };
  }

  try {
    const authorized = await authorizeExerciseChange(exerciseId, dbUser);
    if ("error" in authorized) return { success: false as const, error: authorized.error };
    // The "before" snapshot from the ownership check also enriches the audit diff.
    const { exercise: existing, superAdmin } = authorized;

    const exercise = await exerciseService.updateExercise(exerciseId, parsed.data as Parameters<typeof exerciseService.updateExercise>[1]);
    const diff = diffFields(
      existing as unknown as Record<string, unknown>,
      parsed.data as unknown as Record<string, unknown>,
      ["name", "bodyRegion", "difficultyLevel"]
    );
    await logAudit({
      actorId: dbUser.id,
      actorType: superAdmin ? "SUPER_ADMIN" : deriveActorType(dbUser),
      actorName: `${dbUser.firstName} ${dbUser.lastName}`,
      action: AUDIT_ACTIONS.EXERCISE_UPDATED,
      targetType: "Exercise",
      targetId: exerciseId,
      targetLabel: exercise.name,
      orgId: existing.organizationId ?? null,
      metadata: diff,
    });
    revalidatePath("/exercises");
    revalidatePath(`/exercises/${exerciseId}`);
    if (superAdmin) revalidatePath("/admin/exercises");
    return { success: true as const, data: exercise };
  } catch (error) {
    if (error instanceof ExerciseConflictError) return { success: false as const, error: error.message };
    console.error("Failed to update exercise:", error);
    return { success: false as const, error: "Failed to update exercise" };
  }
}

export async function addExerciseMediaAction(
  exerciseId: string,
  media: { mediaType: "image" | "video"; url: string; altText?: string }
) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  try {
    const authorized = await authorizeExerciseChange(exerciseId, dbUser);
    if ("error" in authorized) return { success: false as const, error: authorized.error };

    const item = await prisma.exerciseMedia.create({
      data: {
        exerciseId,
        mediaType: media.mediaType,
        url: media.url,
        altText: media.altText ?? null,
      },
    });
    revalidatePath(`/exercises/${exerciseId}`);
    revalidatePath(`/exercises/${exerciseId}/edit`);
    return { success: true as const, data: item };
  } catch (error) {
    console.error("Failed to add media:", error);
    return { success: false as const, error: "Failed to add media" };
  }
}

export async function deleteExerciseMediaAction(
  exerciseId: string,
  mediaId: string
) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  try {
    const authorized = await authorizeExerciseChange(exerciseId, dbUser);
    if ("error" in authorized) return { success: false as const, error: authorized.error };

    // The media row must belong to the exercise that was just authorized.
    const { count } = await prisma.exerciseMedia.deleteMany({ where: { id: mediaId, exerciseId } });
    if (count === 0) return { success: false as const, error: "Media not found" };
    revalidatePath(`/exercises/${exerciseId}`);
    revalidatePath(`/exercises/${exerciseId}/edit`);
    return { success: true as const };
  } catch (error) {
    console.error("Failed to delete media:", error);
    return { success: false as const, error: "Failed to delete media" };
  }
}

export async function deleteExerciseAction(exerciseId: string) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  const exercise = await prisma.exercise.findUnique({ where: { id: exerciseId } });
  if (!exercise) return { success: false as const, error: "Exercise not found" };

  const superAdmin = await isSuperAdmin();

  if (!superAdmin) {
    // Trainers can only delete their own organization's exercises
    if (dbUser.role !== "TRAINER") return { success: false as const, error: "Forbidden" };
    const organizationOrgId = dbUser.clerkOrgId ?? null;
    if (exercise.source === "UNIVERSAL") {
      return { success: false as const, error: "Universal exercises can only be deleted by admins" };
    }
    if (exercise.source === "ORGANIZATION" && exercise.organizationId !== organizationOrgId) {
      return { success: false as const, error: "You can only delete your organization's exercises" };
    }
  }

  try {
    // Delete first, then log — the `exercise` fields needed for the audit entry were
    // already fetched above for the authorization check, so there's no need to log
    // before deleting. This ensures a failed delete never produces a false "deleted"
    // audit entry.
    await exerciseService.deleteExercise(exerciseId);
    await logAudit({
      actorId: dbUser.id,
      actorType: superAdmin ? "SUPER_ADMIN" : deriveActorType(dbUser),
      actorName: `${dbUser.firstName} ${dbUser.lastName}`,
      action: AUDIT_ACTIONS.EXERCISE_DELETED,
      targetType: "Exercise",
      targetId: exerciseId,
      targetLabel: exercise.name,
      orgId: exercise.organizationId ?? null,
    });
    revalidatePath("/exercises");
    revalidatePath("/admin/exercises");
    return { success: true as const };
  } catch (error) {
    console.error("Failed to delete exercise:", error);
    return { success: false as const, error: "Failed to delete exercise" };
  }
}

export async function bulkDeleteExercisesAction(exerciseIds: string[]) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  const superAdmin = await isSuperAdmin();
  const organizationOrgId = dbUser.clerkOrgId ?? null;

  const ids = Array.from(new Set(exerciseIds)).filter(Boolean);
  if (ids.length === 0) {
    return { success: false as const, error: "No exercises selected" };
  }

  const exercises = await prisma.exercise.findMany({ where: { id: { in: ids } } });
  const exerciseById = new Map(exercises.map((ex) => [ex.id, ex]));

  const deleted: { id: string; name: string }[] = [];
  const skipped: { id: string; name: string; reason: string }[] = [];

  // Each id is authorized, checked for in-use references, and deleted independently so
  // one blocked or failing id never aborts the rest of the batch.
  for (const id of ids) {
    const exercise = exerciseById.get(id);
    if (!exercise) {
      skipped.push({ id, name: id, reason: "Exercise not found" });
      continue;
    }

    if (!superAdmin) {
      if (dbUser.role !== "TRAINER") {
        skipped.push({ id, name: exercise.name, reason: "Forbidden" });
        continue;
      }
      if (exercise.source === "UNIVERSAL") {
        skipped.push({ id, name: exercise.name, reason: "Universal exercises can only be deleted by admins" });
        continue;
      }
      if (exercise.source === "ORGANIZATION" && exercise.organizationId !== organizationOrgId) {
        skipped.push({ id, name: exercise.name, reason: "You can only delete your organization's exercises" });
        continue;
      }
    }

    const [planUsage, blockUsage, blockV2Usage] = await Promise.all([
      prisma.planExercise.count({ where: { exerciseId: id } }),
      prisma.blockExercise.count({ where: { exerciseId: id } }),
      prisma.blockExerciseV2.count({ where: { exerciseId: id } }),
    ]);
    if (planUsage + blockUsage + blockV2Usage > 0) {
      skipped.push({ id, name: exercise.name, reason: "In use by one or more trainer workouts/programs" });
      continue;
    }

    try {
      await exerciseService.deleteExercise(id);
      await logAudit({
        actorId: dbUser.id,
        actorType: superAdmin ? "SUPER_ADMIN" : deriveActorType(dbUser),
        actorName: `${dbUser.firstName} ${dbUser.lastName}`,
        action: AUDIT_ACTIONS.EXERCISE_DELETED,
        targetType: "Exercise",
        targetId: id,
        targetLabel: exercise.name,
        orgId: exercise.organizationId ?? null,
      });
      deleted.push({ id, name: exercise.name });
    } catch (error) {
      console.error(`Failed to delete exercise ${id}:`, error);
      skipped.push({ id, name: exercise.name, reason: "Failed to delete" });
    }
  }

  if (deleted.length > 0) {
    revalidatePath("/exercises");
    revalidatePath("/admin/exercises");
  }

  return { success: true as const, deletedCount: deleted.length, skipped };
}

export async function toggleExerciseFavoriteAction(exerciseId: string, isFavorite: boolean) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  try {
    await exerciseService.toggleExerciseFavorite(dbUser.id, exerciseId, isFavorite);
    revalidatePath("/exercises");
    return { success: true as const };
  } catch (error) {
    console.error("Failed to toggle exercise favorite:", error);
    return { success: false as const, error: "Failed to update favorite" };
  }
}

export async function createOrganizationExerciseAction(input: {
  name: string;
  description?: string;
  bodyRegion?: string[];
  musclesTargeted?: string[];
  difficultyLevel?: string;
  videoUrl?: string;
  exercisePhases?: string[];
}) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };
  if (dbUser.role !== "TRAINER") return { success: false as const, error: "Forbidden" };

  const organizationOrgId = dbUser.clerkOrgId ?? null;
  if (!organizationOrgId) {
    return { success: false as const, error: "Your account isn't linked to an organization yet" };
  }

  try {
    const exercise = await exerciseService.createExercise({
      name: input.name.trim(),
      description: input.description?.trim() || undefined,
      bodyRegion: (input.bodyRegion ?? []) as BodyRegion[],
      musclesTargeted: (input.musclesTargeted ?? [])
        .map((m) => m.trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 50),
      difficultyLevel: input.difficultyLevel
        ? (input.difficultyLevel as DifficultyLevel)
        : undefined,
      equipmentRequired: [],
      contraindications: [],
      videoUrl: input.videoUrl?.trim() || undefined,
      createdById: dbUser.id,
      source: organizationOrgId ? "ORGANIZATION" : "UNIVERSAL",
      organizationId: organizationOrgId ?? undefined,
      exercisePhases: (input.exercisePhases as ExercisePhase[] | undefined) ?? [],
    });

    revalidatePath("/exercises");
    return { success: true as const, data: exercise };
  } catch (error) {
    if (error instanceof ExerciseConflictError) return { success: false as const, error: error.message };
    console.error("Failed to create organization exercise:", error);
    return { success: false as const, error: "Failed to create exercise" };
  }
}
