import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    organization: { findFirst: vi.fn() },
    exerciseSet: { findUnique: vi.fn(), update: vi.fn() },
    blockExerciseV2: { findUnique: vi.fn(), update: vi.fn() },
    workoutBlockV2: { findUnique: vi.fn(), update: vi.fn() },
  },
}))
vi.mock('@/lib/services/client.service', () => ({ getClientIdsForTrainer: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { updateSet, updateBlockExercise, updateBlock } from '../calendar-workout-actions'

const mockAuth = vi.mocked(auth)
const mockUserFind = vi.mocked(prisma.user.findUnique)
const mockSetFind = vi.mocked(prisma.exerciseSet.findUnique)
const mockSetUpdate = vi.mocked(prisma.exerciseSet.update)
const mockBeFind = vi.mocked(prisma.blockExerciseV2.findUnique)
const mockBeUpdate = vi.mocked(prisma.blockExerciseV2.update)
const mockBlockFind = vi.mocked(prisma.workoutBlockV2.findUnique)
const mockBlockUpdate = vi.mocked(prisma.workoutBlockV2.update)

const trainer = { id: 'trainer_1', clerkId: 'clerk_1', role: 'TRAINER' }
const ownedWorkout = { workout: { program: { trainerId: 'trainer_1' } } }

beforeEach(() => {
  vi.clearAllMocks()
  mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
  mockUserFind.mockResolvedValue(trainer as never)
  mockSetFind.mockResolvedValue({ blockExercise: { block: ownedWorkout } } as never)
  mockBeFind.mockResolvedValue({ block: ownedWorkout } as never)
  mockBlockFind.mockResolvedValue(ownedWorkout as never)
  mockSetUpdate.mockResolvedValue({} as never)
  mockBeUpdate.mockResolvedValue({ id: 'be_1', notes: null, orderIndex: 0 } as never)
  mockBlockUpdate.mockResolvedValue({ id: 'block_1', name: null, type: 'NORMAL', rounds: 1, timeCap: null, restBetweenRounds: null } as never)
})

function writtenData(mock: { mock: { calls: unknown[][] } }) {
  const arg = mock.mock.calls[0][0] as { data: Record<string, unknown> }
  // Prisma ignores undefined keys; only the defined ones are actually written.
  return Object.fromEntries(Object.entries(arg.data).filter(([, v]) => v !== undefined))
}

describe('updateSet payload', () => {
  it('writes only editable set fields and drops a smuggled blockExerciseId', async () => {
    const result = await updateSet('set_1', { targetReps: 8, blockExerciseId: 'victim_be' } as never)

    expect(result.success).toBe(true)
    expect(writtenData(mockSetUpdate)).toEqual({ targetReps: 8 })
  })

  it('keeps the editor payloads working (nulls and unit strings)', async () => {
    await updateSet('set_1', { targetWeight: null })
    expect(writtenData(mockSetUpdate)).toEqual({ targetWeight: null })

    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(trainer as never)
    mockSetFind.mockResolvedValue({ blockExercise: { block: ownedWorkout } } as never)
    await updateSet('set_1', { targetDurationUnit: 'MIN' })
    expect(writtenData(mockSetUpdate)).toEqual({ targetDurationUnit: 'MIN' })
  })

  it('rejects out-of-range values', async () => {
    expect((await updateSet('set_1', { targetRPE: 11 })).success).toBe(false)
    expect((await updateSet('set_1', { targetReps: -3 })).success).toBe(false)
    expect((await updateSet('set_1', { targetDurationUnit: 'HOURS' })).success).toBe(false)
    expect(mockSetUpdate).not.toHaveBeenCalled()
  })
})

describe('updateBlockExercise payload', () => {
  it('drops smuggled blockId / exerciseId', async () => {
    const result = await updateBlockExercise('be_1', {
      notes: 'slow eccentric',
      blockId: 'victim_block',
      exerciseId: 'private_exercise',
    } as never)

    expect(result.success).toBe(true)
    expect(writtenData(mockBeUpdate)).toEqual({ notes: 'slow eccentric' })
  })
})

describe('updateBlock payload', () => {
  it('drops a smuggled workoutId so a block cannot move into another program', async () => {
    const result = await updateBlock('block_1', { rounds: 3, workoutId: 'victim_workout' } as never)

    expect(result.success).toBe(true)
    expect(writtenData(mockBlockUpdate)).toEqual({ rounds: 3 })
  })

  it('rejects an unknown block type and zero rounds', async () => {
    expect((await updateBlock('block_1', { type: 'HACK' })).success).toBe(false)
    expect((await updateBlock('block_1', { rounds: 0 })).success).toBe(false)
    expect(mockBlockUpdate).not.toHaveBeenCalled()
  })

  it('refuses a block the trainer does not own before parsing', async () => {
    mockBlockFind.mockResolvedValue({ workout: { program: { trainerId: 'someone_else' } } } as never)

    const result = await updateBlock('block_1', { name: 'x' })

    expect(result.success).toBe(false)
    expect(mockBlockUpdate).not.toHaveBeenCalled()
  })
})
