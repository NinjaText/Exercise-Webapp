"use server";

import { activeCallerOnly } from "@/lib/auth/active-user";
import { isSuperAdmin } from "@/lib/current-user";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import type { BodyRegion, DifficultyLevel, ExercisePhase } from "@prisma/client";
import { logAudit, deriveActorType, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import { isYouTubeUrl, extractYouTubeId, getYouTubeThumbnail } from "@/lib/utils/video";
import type { CsvExerciseRow } from "@/lib/validators/csv-exercise";
import {
  findBatchExerciseConflictDetails,
  findBatchExerciseConflicts,
  type BatchExerciseConflict,
} from "@/lib/services/exercise-uniqueness.service";

// Keeps a rejected import's toast readable when many rows collide.
function summarizeConflicts(messages: string[]): string {
  const shown = messages.slice(0, 5).join("\n");
  const rest = messages.length - 5;
  return `Duplicate exercises — nothing was imported:\n${shown}${rest > 0 ? `\n…and ${rest} more` : ""}`;
}

export interface BulkExerciseInput {
  name: string;
  description?: string;
  instructions?: string;
  bodyRegion: string[];
  difficultyLevel: string;
  exercisePhases?: string[];
  musclesTargeted: string[];
  equipmentRequired: string[];
  contraindications: string[];
  commonMistakes?: string;
  defaultSets?: number;
  defaultReps?: number;
  videoUrl?: string;
  imageUrl?: string;
  isAssessment?: boolean;
}

export interface BulkImportOptions {
  /** Super admin publishing to the Universal library (duplicates checked against every active exercise). */
  universal?: boolean;
}

async function getBulkTrainer(options: BulkImportOptions = {}) {
  const { userId } = await auth();
  if (!userId) return { error: "Unauthorized" } as const;

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { error: "User not found" } as const;

  if (options.universal) {
    // Universal is admin-curated; a trainer asking for it gets the same
    // refusal as any other forbidden write, never a silent fallback to org.
    if (!(await isSuperAdmin())) return { error: "Forbidden" } as const;
    return { dbUser, orgData: { source: "UNIVERSAL" as const }, superAdmin: true } as const;
  }

  if (dbUser.role !== "TRAINER") return { error: "Forbidden" } as const;

  // A trainer's imports always go to their org library — never Universal.
  if (!dbUser.clerkOrgId) return { error: "Your account isn't linked to an organization yet" } as const;
  const orgData = { source: "ORGANIZATION" as const, organizationId: dbUser.clerkOrgId };
  return { dbUser, orgData, superAdmin: false } as const;
}

function duplicateCountMessage(conflicts: BatchExerciseConflict[]): string {
  const count = new Set(conflicts.map((c) => c.index)).size;
  return count === 1
    ? "1 duplicate exercise — nothing was imported. It's marked below."
    : `${count} duplicate exercises — nothing was imported. They're marked below.`;
}

/**
 * Read-only duplicate check the bulk import form runs while rows are being
 * reviewed, so duplicates are flagged on their rows before Publish.
 * `index` in each conflict refers to the position in `rows`.
 */
export async function checkBulkExerciseConflictsAction(
  rows: { name: string; videoUrl?: string }[],
  options: BulkImportOptions = {}
) {
  const caller = await getBulkTrainer(options);
  if ("error" in caller) return { success: false as const, error: caller.error };
  if (rows.length > 200) return { success: false as const, error: "Too many rows" };

  const conflicts = await findBatchExerciseConflictDetails(
    rows.map((r) => ({ name: r.name.trim(), videoUrl: r.videoUrl?.trim() || null })),
    caller.orgData
  );
  return { success: true as const, conflicts };
}

export async function bulkCreateExercisesAction(
  exercises: BulkExerciseInput[],
  options: BulkImportOptions = {}
) {
  const caller = await getBulkTrainer(options);
  if ("error" in caller) return { success: false as const, error: caller.error };
  const { dbUser, orgData, superAdmin } = caller;

  if (!exercises.length) return { success: false as const, error: "No exercises provided" };

  const conflicts = await findBatchExerciseConflictDetails(
    exercises.map((ex) => ({ name: ex.name.trim(), videoUrl: ex.videoUrl?.trim() || null })),
    orgData
  );
  if (conflicts.length > 0) {
    return { success: false as const, error: duplicateCountMessage(conflicts), conflicts };
  }

  try {
    const created = await prisma.$transaction(
      exercises.map((ex) =>
        prisma.exercise.create({
          data: {
            name: ex.name.trim(),
            description: ex.description?.trim() || null,
            instructions: ex.instructions?.trim() || null,
            bodyRegion: ex.bodyRegion as BodyRegion[],
            difficultyLevel: ex.difficultyLevel as DifficultyLevel,
            exercisePhases: (ex.exercisePhases as ExercisePhase[] | undefined) ?? [],
            musclesTargeted: ex.musclesTargeted,
            equipmentRequired: ex.equipmentRequired,
            contraindications: ex.contraindications,
            commonMistakes: ex.commonMistakes?.trim() || null,
            defaultSets: ex.defaultSets || null,
            defaultReps: ex.defaultReps || null,
            videoUrl: ex.videoUrl?.trim() || null,
            imageUrl: ex.imageUrl?.trim() || null,
            videoProvider: ex.videoUrl ? "youtube" : null,
            createdById: dbUser.id,
            isActive: true,
            isAssessment: ex.isAssessment ?? false,
            ...orgData,
          },
        })
      )
    );

    await logAudit({
      actorId: dbUser.id,
      actorType: superAdmin ? "SUPER_ADMIN" : deriveActorType(dbUser),
      actorName: `${dbUser.firstName} ${dbUser.lastName}`,
      action: AUDIT_ACTIONS.EXERCISE_CREATED,
      targetType: "Exercise",
      orgId: superAdmin ? null : dbUser.clerkOrgId,
      metadata: { count: created.length, names: created.slice(0, 20).map((e) => e.name), universal: !!superAdmin },
    });

    revalidatePath("/exercises");
    revalidatePath("/admin/exercises");
    return { success: true as const, count: created.length };
  } catch (error) {
    console.error("Failed to bulk create exercises:", error);
    return { success: false as const, error: "Failed to create exercises" };
  }
}

function splitPipe(val: string | undefined): string[] {
  if (!val) return [];
  return val.split("|").map((s) => s.trim()).filter(Boolean);
}

export async function importExercisesFromCsvAction(rows: CsvExerciseRow[]) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Unauthorized" };

  const dbUser = await activeCallerOnly(await prisma.user.findUnique({ where: { clerkId: userId } }));
  if (!dbUser) return { success: false as const, error: "User not found" };

  const allowedEmails = (process.env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (!allowedEmails.includes(dbUser.email.toLowerCase())) {
    return { success: false as const, error: "Forbidden" };
  }

  if (!rows.length) return { success: false as const, error: "No rows provided" };

  const conflicts = await findBatchExerciseConflicts(
    rows.map((row) => ({ name: row.name.trim(), videoUrl: row.videoUrl ?? null })),
    { source: "UNIVERSAL" }
  );
  if (conflicts.length > 0) return { success: false as const, error: summarizeConflicts(conflicts) };

  try {
    const created = await prisma.$transaction(
      rows.map((row) => {
        let imageUrl: string | null = null;
        let videoProvider: string | null = null;

        if (row.videoUrl) {
          if (isYouTubeUrl(row.videoUrl)) {
            const ytId = extractYouTubeId(row.videoUrl);
            imageUrl = ytId ? getYouTubeThumbnail(ytId) : null;
            videoProvider = "youtube";
          }
        }

        return prisma.exercise.create({
          data: {
            name: row.name.trim(),
            description: row.description ?? null,
            instructions: row.instructions ?? null,
            bodyRegion: [row.bodyRegion] as BodyRegion[],
            difficultyLevel: row.difficultyLevel as DifficultyLevel,
            exercisePhases: (row.exercisePhases as ExercisePhase[] | undefined) ?? [],
            musclesTargeted: splitPipe(row.musclesTargeted),
            equipmentRequired: splitPipe(row.equipmentRequired),
            contraindications: splitPipe(row.contraindications),
            commonMistakes: row.commonMistakes ?? null,
            defaultSets: row.defaultSets ?? null,
            defaultReps: row.defaultReps ?? null,
            defaultHoldSeconds: row.defaultHoldSeconds ?? null,
            cuesThumbnail: row.cuesThumbnail ?? null,
            indicationTags: splitPipe(row.indicationTags),
            rehabStage: row.rehabStage ?? null,
            videoUrl: row.videoUrl ?? null,
            videoProvider,
            imageUrl,
            createdById: dbUser.id,
            isActive: true,
          },
        });
      })
    );

    await logAudit({
      actorId: dbUser.id,
      actorType: deriveActorType(dbUser),
      actorName: `${dbUser.firstName} ${dbUser.lastName}`,
      action: AUDIT_ACTIONS.EXERCISE_CREATED,
      targetType: "Exercise",
      orgId: dbUser.clerkOrgId,
      metadata: { count: created.length, names: created.slice(0, 20).map((e) => e.name), source: "csv_import" },
    });

    revalidatePath("/admin/exercises");
    return { success: true as const, count: created.length };
  } catch (error) {
    console.error("CSV import failed:", error);
    return { success: false as const, error: "Failed to import exercises" };
  }
}
