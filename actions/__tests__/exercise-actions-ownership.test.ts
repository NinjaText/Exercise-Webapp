import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * S4: editing an exercise (fields, media) uses the same ownership gate as
 * deleting one — a trainer may only change their own org's exercises, and
 * UNIVERSAL ones only as a super admin.
 */
const trainer = { id: 'trainer_1', role: 'TRAINER', clerkOrgId: 'org_1', firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' }

vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn().mockResolvedValue({ userId: 'clerk_1', orgId: 'org_1' }) }))
vi.mock('@/lib/current-user', () => ({ isSuperAdmin: vi.fn().mockResolvedValue(false) }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    organization: { findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
    exercise: { findUnique: vi.fn() },
    exerciseMedia: { create: vi.fn(), deleteMany: vi.fn() },
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/services/exercise.service', () => ({
  updateExercise: vi.fn().mockResolvedValue({ id: 'ex_1', name: 'Squat Updated' }),
}))
vi.mock('@/lib/validators/exercise', () => ({
  createExerciseSchema: { safeParse: (v: unknown) => ({ success: true, data: v }) },
  updateExerciseSchema: { safeParse: (v: unknown) => ({ success: true, data: v }) },
}))
vi.mock('@/lib/services/audit-log.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/audit-log.service')>()
  return { ...actual, logAudit: vi.fn(), deriveActorType: vi.fn(() => 'TRAINER') }
})

import { prisma } from '@/lib/prisma'
import { isSuperAdmin } from '@/lib/current-user'
import * as exerciseService from '@/lib/services/exercise.service'
import { logAudit } from '@/lib/services/audit-log.service'
import { updateExerciseAction, addExerciseMediaAction, deleteExerciseMediaAction } from '../exercise-actions'

const own = { id: 'ex_1', name: 'Squat', source: 'ORGANIZATION', organizationId: 'org_1' }
const foreign = { id: 'ex_2', name: 'Lunge', source: 'ORGANIZATION', organizationId: 'org_other' }
const universal = { id: 'ex_3', name: 'Plank', source: 'UNIVERSAL', organizationId: null }
const media = { mediaType: 'image' as const, url: 'https://cdn/x.png' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(prisma.user.findUnique).mockResolvedValue(trainer as never)
  vi.mocked(prisma.exerciseMedia.create).mockResolvedValue({ id: 'm_1' } as never)
  vi.mocked(prisma.exerciseMedia.deleteMany).mockResolvedValue({ count: 1 } as never)
})

describe('trainer', () => {
  it('may edit, add media to and remove media from their own org exercise', async () => {
    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(own as never)
    expect((await updateExerciseAction('ex_1', { name: 'Squat Updated' })).success).toBe(true)
    expect((await addExerciseMediaAction('ex_1', media)).success).toBe(true)
    expect((await deleteExerciseMediaAction('ex_1', 'm_1')).success).toBe(true)
    // The media row must belong to the authorized exercise.
    expect(prisma.exerciseMedia.deleteMany).toHaveBeenCalledWith({ where: { id: 'm_1', exerciseId: 'ex_1' } })
  })

  it.each([
    ['another org’s exercise', foreign, "You can only edit your organization's exercises"],
    ['a UNIVERSAL exercise', universal, 'Universal exercises can only be edited by admins'],
  ])('is refused on %s', async (_label, exercise, error) => {
    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(exercise as never)
    expect(await updateExerciseAction(exercise.id, { name: 'Hacked' })).toEqual({ success: false, error })
    expect(await addExerciseMediaAction(exercise.id, media)).toEqual({ success: false, error })
    expect(await deleteExerciseMediaAction(exercise.id, 'm_1')).toEqual({ success: false, error })
    expect(exerciseService.updateExercise).not.toHaveBeenCalled()
    expect(prisma.exerciseMedia.create).not.toHaveBeenCalled()
    expect(prisma.exerciseMedia.deleteMany).not.toHaveBeenCalled()
    expect(logAudit).not.toHaveBeenCalled()
  })

  it('is refused on an unknown exercise', async () => {
    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(null)
    expect(await updateExerciseAction('nope', { name: 'X' })).toEqual({ success: false, error: 'Exercise not found' })
  })

  it('reports a media row that is not on this exercise as not found', async () => {
    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(own as never)
    vi.mocked(prisma.exerciseMedia.deleteMany).mockResolvedValue({ count: 0 } as never)
    expect(await deleteExerciseMediaAction('ex_1', 'm_of_other_exercise')).toEqual({ success: false, error: 'Media not found' })
  })
})

describe('client', () => {
  it('is refused even on an exercise in their org', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...trainer, role: 'CLIENT' } as never)
    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(own as never)
    expect(await updateExerciseAction('ex_1', { name: 'X' })).toEqual({ success: false, error: 'Forbidden' })
    expect(await addExerciseMediaAction('ex_1', media)).toEqual({ success: false, error: 'Forbidden' })
  })
})

describe('super admin', () => {
  beforeEach(() => vi.mocked(isSuperAdmin).mockResolvedValue(true))

  it('may edit UNIVERSAL and other orgs’ exercises, audited as SUPER_ADMIN', async () => {
    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(universal as never)
    expect((await updateExerciseAction('ex_3', { name: 'Plank Updated' })).success).toBe(true)
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ actorType: 'SUPER_ADMIN', targetId: 'ex_3' }))

    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(foreign as never)
    expect((await addExerciseMediaAction('ex_2', media)).success).toBe(true)
  })
})

describe('session org vs DB org', () => {
  beforeEach(() => vi.mocked(isSuperAdmin).mockResolvedValue(false))

  it('scopes by the DB org, never the Clerk session org', async () => {
    const { auth } = await import('@clerk/nextjs/server')
    // Session points at another org the user is a member of (e.g. a former client).
    vi.mocked(auth).mockResolvedValueOnce({ userId: 'clerk_1', orgId: 'org_other' } as never)
    vi.mocked(prisma.exercise.findUnique).mockResolvedValue(foreign as never)
    expect(await updateExerciseAction('ex_2', { name: 'X' })).toEqual({
      success: false,
      error: "You can only edit your organization's exercises",
    })
    expect(exerciseService.updateExercise).not.toHaveBeenCalled()
  })
})
