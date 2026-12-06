import { prisma } from "@/lib/prisma";
import type { PlanStatus, Prisma } from "@prisma/client";

export async function createPlan(data: {
  clientId?: string | null;
  createdById: string;
  title: string;
  description?: string;
  durationMinutes?: number;
  daysPerWeek?: number;
  aiGenerationParams?: Record<string, unknown>;
  exercises: {
    exerciseId: string;
    dayOfWeek?: number;
    orderIndex: number;
    sets: number;
    reps?: number;
    durationSeconds?: number;
    restSeconds?: number;
    notes?: string;
  }[];
}) {
  const { exercises, aiGenerationParams, clientId, ...planData } = data;

  return prisma.workoutPlan.create({
    data: {
      ...planData,
      ...(clientId ? { clientId } : {}),
      aiGenerationParams: aiGenerationParams
        ? (aiGenerationParams as Prisma.InputJsonValue)
        : undefined,
      exercises: {
        create: exercises,
      },
    },
    include: {
      exercises: {
        include: { exercise: true },
        orderBy: { orderIndex: "asc" },
      },
      client: true,
    },
  });
}

export async function getPlanById(id: string) {
  return prisma.workoutPlan.findUnique({
    where: { id },
    include: {
      exercises: {
        where: { isActive: true },
        include: {
          exercise: { include: { media: true } },
          feedback: {
            orderBy: { createdAt: "desc" },
            take: 3,
          },
        },
        orderBy: { orderIndex: "asc" },
      },
      client: { include: { clientProfile: true } },
      createdBy: true,
      _count: { select: { sessions: true } },
    },
  });
}

export async function getPlansForClient(clientId: string) {
  return prisma.workoutPlan.findMany({
    where: { clientId },
    include: {
      createdBy: true,
      _count: { select: { exercises: true, sessions: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getPlansCreatedBy(trainerId: string) {
  return prisma.workoutPlan.findMany({
    where: { createdById: trainerId },
    include: {
      client: true,
      _count: { select: { exercises: true, sessions: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function updatePlanExercise(
  id: string,
  data: Partial<{
    sets: number;
    reps: number;
    durationSeconds: number;
    restSeconds: number;
    notes: string;
    isActive: boolean;
    orderIndex: number;
  }>
) {
  // Built field by field: never spread a caller's object into Prisma, or a
  // relation id (planId, exerciseId) could ride along and re-parent the row.
  return prisma.planExercise.update({
    where: { id },
    data: {
      sets: data.sets,
      reps: data.reps,
      durationSeconds: data.durationSeconds,
      restSeconds: data.restSeconds,
      notes: data.notes,
      isActive: data.isActive,
      orderIndex: data.orderIndex,
    },
  });
}

export async function swapExercise(planExerciseId: string, newExerciseId: string) {
  const planExercise = await prisma.planExercise.findUnique({
    where: { id: planExerciseId },
    select: { planId: true },
  });

  if (!planExercise) throw new Error("Plan exercise not found");

  await prisma.planExercise.update({
    where: { id: planExerciseId },
    data: { exerciseId: newExerciseId },
  });

  await prisma.workoutPlan.update({
    where: { id: planExercise.planId },
    data: { version: { increment: 1 } },
  });
}

export async function updatePlanStatus(planId: string, status: PlanStatus) {
  return prisma.workoutPlan.update({
    where: { id: planId },
    data: { status },
  });
}

export async function deletePlan(planId: string) {
  return prisma.workoutPlan.update({
    where: { id: planId },
    data: { status: "ARCHIVED" },
  });
}

export async function updatePlanBlocks(
  planId: string,
  blocks: {
    id?: string;
    name: string;
    description?: string;
    orderIndex: number;
    exercises: {
      id?: string;
      exerciseId: string;
      orderIndex: number;
      sets?: number;
      reps?: number;
      durationSeconds?: number;
      restSeconds?: number;
      notes?: string;
    }[];
  }[]
) {
  await prisma.workoutBlock.deleteMany({
    where: { planId }
  });

  for (const block of blocks) {
    if (!block.name) continue; // skip empty blocks
    
    await prisma.workoutBlock.create({
      data: {
        planId,
        name: block.name,
        description: block.description || "",
        orderIndex: block.orderIndex,
        exercises: {
          create: block.exercises.map(e => ({
            exerciseId: e.exerciseId,
            orderIndex: e.orderIndex,
            sets: e.sets || null,
            reps: e.reps || null,
            durationSeconds: e.durationSeconds || null,
            restSeconds: e.restSeconds || null,
            notes: e.notes || "",
            isActive: true
          }))
        }
      }
    });
  }

  return prisma.workoutPlan.update({
    where: { id: planId },
    data: { version: { increment: 1 } },
  });
}

