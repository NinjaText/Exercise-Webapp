import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    workoutSessionV2: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    sessionExerciseLog: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    setLog: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    blockExerciseV2: { findUnique: vi.fn() },
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/services/notification.service', () => ({
  notifyUser: vi.fn().mockResolvedValue(undefined),
  createNotification: vi.fn().mockResolvedValue(undefined),
  NOTIFICATION_TYPES: {
    SESSION_COMPLETED: 'SESSION_COMPLETED',
    EXERCISE_NOTE: 'EXERCISE_NOTE',
  },
}))
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/org-capabilities.server', async () => {
  const { getOrgCapabilities } = await vi.importActual<typeof import('@/lib/org-capabilities')>('@/lib/org-capabilities')
  return { getCapabilitiesForUser: vi.fn(async () => getOrgCapabilities(null)) }
})

import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { notifyUser } from '@/lib/services/notification.service'
import { getCapabilitiesForUser } from '@/lib/org-capabilities.server'
import { getOrgCapabilities, getUserCapabilities } from '@/lib/org-capabilities'
import { completeSessionV2Action, updateSetLogV2Action, markExerciseDoneAction, updateExerciseActualSetsAction } from '../session-v2-actions'

const mockAuth = vi.mocked(auth)
const mockUserFind = vi.mocked(prisma.user.findUnique)
const mockSessionFind = vi.mocked(prisma.workoutSessionV2.findUnique)
const mockSessionUpdate = vi.mocked(prisma.workoutSessionV2.update)
const mockSessionUpdateMany = vi.mocked(prisma.workoutSessionV2.updateMany)
const mockExerciseLogFind = vi.mocked(prisma.sessionExerciseLog.findFirst)
const mockExerciseLogCreate = vi.mocked(prisma.sessionExerciseLog.create)
const mockExerciseLogUpdate = vi.mocked(prisma.sessionExerciseLog.update)
const mockSetLogFind = vi.mocked(prisma.setLog.findFirst)
const mockSetLogFindMany = vi.mocked(prisma.setLog.findMany)
const mockSetLogCreate = vi.mocked(prisma.setLog.create)
const mockBlockExerciseFind = vi.mocked(prisma.blockExerciseV2.findUnique)

const dbClient = { id: 'client_1', clerkId: 'clerk_1', firstName: 'Jane', lastName: 'Doe', role: 'CLIENT' }

/** A normal block with three prescribed sets. */
const threeSetBlockExercise = {
  orderIndex: 0,
  activityType: 'STRENGTH',
  sets: [{ id: 's1' }, { id: 's2' }, { id: 's3' }],
  block: { type: 'NORMAL', rounds: 1, workoutId: 'workout_1' },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  mockSessionUpdateMany.mockResolvedValue({ count: 1 } as never)
  mockSetLogFindMany.mockResolvedValue([] as never)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('completeSessionV2Action', () => {
  it('stamps scheduleVariance="ON_TIME" when completed the same UTC day as scheduled', async () => {
    vi.setSystemTime(new Date('2026-08-20T15:00:00.000Z'))
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind
      .mockResolvedValueOnce({ status: 'IN_PROGRESS', scheduledDate: new Date('2026-08-20T00:00:00.000Z') } as never)
      .mockResolvedValue(null as never)

    const result = await completeSessionV2Action('session_1', 7, 'felt good')

    expect(result.success).toBe(true)
    // Atomic claim: only a not-yet-completed row is flipped.
    expect(mockSessionUpdateMany).toHaveBeenCalledWith({
      where: { id: 'session_1', clientId: 'client_1', status: { not: 'COMPLETED' } },
      data: {
        status: 'COMPLETED',
        completedAt: new Date('2026-08-20T15:00:00.000Z'),
        overallRPE: 7,
        overallNotes: 'felt good',
        scheduleVariance: 'ON_TIME',
      },
    })
  })

  it('stamps scheduleVariance="EARLY" when completed before the scheduled UTC day', async () => {
    vi.setSystemTime(new Date('2026-08-18T15:00:00.000Z'))
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind
      .mockResolvedValueOnce({ status: 'IN_PROGRESS', scheduledDate: new Date('2026-08-20T00:00:00.000Z') } as never)
      .mockResolvedValue(null as never)

    await completeSessionV2Action('session_1')

    expect(mockSessionUpdateMany).toHaveBeenCalledWith({
      where: { id: 'session_1', clientId: 'client_1', status: { not: 'COMPLETED' } },
      data: expect.objectContaining({ scheduleVariance: 'EARLY' }),
    })
  })

  it('returns an error and skips the update when the session is not found', async () => {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind.mockResolvedValue(null as never)

    const result = await completeSessionV2Action('missing_session')

    expect(result.success).toBe(false)
    expect(mockSessionUpdateMany).not.toHaveBeenCalled()
  })

  it('is idempotent: an already-completed session is left untouched and reported as such', async () => {
    // Regression: re-finishing used to overwrite completedAt (keeping the old
    // startedAt), inflating "minutes exercised" by days, and re-notified the trainer.
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind.mockResolvedValue({
      status: 'COMPLETED',
      scheduledDate: new Date('2026-08-20T00:00:00.000Z'),
      startedAt: new Date('2026-08-20T10:00:00.000Z'),
    } as never)

    const result = await completeSessionV2Action('session_1', 5)

    expect(result).toEqual({ success: true, alreadyCompleted: true })
    expect(mockSessionUpdateMany).not.toHaveBeenCalled()
    expect(mockSessionUpdate).not.toHaveBeenCalled()
    expect(notifyUser).not.toHaveBeenCalled()
  })

  it('stores the tracker-reported duration, rounded and capped at a day', async () => {
    vi.setSystemTime(new Date('2026-08-20T15:00:00.000Z'))
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind
      .mockResolvedValue({ status: 'IN_PROGRESS', scheduledDate: new Date('2026-08-20T00:00:00.000Z') } as never)

    await completeSessionV2Action('session_1', 5, undefined, 4.4)
    expect(mockSessionUpdateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ durationMinutes: 4 }) })
    )

    await completeSessionV2Action('session_1', 5, undefined, 99_999)
    expect(mockSessionUpdateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ durationMinutes: 24 * 60 }) })
    )

    await completeSessionV2Action('session_1', 5, undefined, Number.NaN)
    const last = mockSessionUpdateMany.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> }
    expect('durationMinutes' in last.data).toBe(false)
  })

  it('stamps ON_TIME against a rescheduled session\'s CURRENT scheduledDate, not its original', async () => {
    // Regression guard for the adherence-neutrality rule: a session that was
    // rescheduled and then completed on the new date must read as ON_TIME.
    // completeSessionV2Action always fetches the session's current scheduledDate
    // fresh from the DB, so this passes by construction as long as nothing
    // reintroduces a cached/original date into this path.
    vi.setSystemTime(new Date('2026-08-24T12:00:00.000Z'))
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind
      // scheduledDate reflects the NEW date after a reschedule away from an
      // original of 2026-08-20 (originalScheduledDate is irrelevant here).
      .mockResolvedValueOnce({ status: 'IN_PROGRESS', scheduledDate: new Date('2026-08-24T00:00:00.000Z') } as never)
      .mockResolvedValue(null as never)

    await completeSessionV2Action('session_1')

    expect(mockSessionUpdateMany).toHaveBeenCalledWith({
      where: { id: 'session_1', clientId: 'client_1', status: { not: 'COMPLETED' } },
      data: expect.objectContaining({ scheduleVariance: 'ON_TIME' }),
    })
  })
})

describe('completeSessionV2Action coach notifications', () => {
  const trainer = { id: 'trainer_1', firstName: 'Tom', lastName: 'Coach', email: 't@x.com' }
  const fullSession = {
    workout: { name: 'Leg Day', program: { id: 'prog_1', name: 'Strength', trainer } },
    exerciseLogs: [],
  }

  function arrange(orgType: 'TRAINER' | 'CLUB') {
    vi.setSystemTime(new Date('2026-08-20T15:00:00.000Z'))
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue({ ...dbClient, clerkOrgId: 'org_1' } as never)
    mockSessionFind
      .mockResolvedValueOnce({ status: 'IN_PROGRESS', scheduledDate: new Date('2026-08-20T00:00:00.000Z'), workout: { name: 'Leg Day' } } as never)
      .mockResolvedValue(fullSession as never)
    vi.mocked(getCapabilitiesForUser).mockResolvedValue(getOrgCapabilities({ type: orgType }))
  }

  it('still notifies the program trainer for trainer-org clients (regression)', async () => {
    arrange('TRAINER')
    const result = await completeSessionV2Action('session_1')
    expect(result.success).toBe(true)
    expect(getCapabilitiesForUser).toHaveBeenCalledWith(expect.objectContaining({ id: 'client_1', clerkOrgId: 'org_1' }))
    expect(notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'trainer_1', type: 'SESSION_COMPLETED', recipientEmail: 't@x.com' })
    )
  })

  it('does not notify the platform staff trainer for club members', async () => {
    arrange('CLUB')
    const result = await completeSessionV2Action('session_1')
    expect(result.success).toBe(true)
    expect(notifyUser).not.toHaveBeenCalled()
    // Only the completion read — the notify helpers never load the session.
    expect(mockSessionFind).toHaveBeenCalledTimes(1)
  })

  it('notifies the club trainer for a coached club member', async () => {
    arrange('CLUB')
    vi.mocked(getCapabilitiesForUser).mockResolvedValue(
      getUserCapabilities({ orgType: 'CLUB', role: 'CLIENT', coachingActive: true })
    )
    const result = await completeSessionV2Action('session_1')
    expect(result.success).toBe(true)
    expect(notifyUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 'trainer_1', type: 'SESSION_COMPLETED' }))
  })

  it('completes the session even if the capability lookup fails', async () => {
    arrange('TRAINER')
    vi.mocked(getCapabilitiesForUser).mockRejectedValueOnce(new Error('db down'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await completeSessionV2Action('session_1')
    expect(result.success).toBe(true)
    expect(notifyUser).not.toHaveBeenCalled()
    err.mockRestore()
  })
})

describe('updateSetLogV2Action', () => {
  function arrangeSetLog() {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind.mockResolvedValue({ id: 'session_1', workoutId: 'workout_1', status: 'IN_PROGRESS' } as never)
    mockSessionUpdate.mockResolvedValue({} as never)
    mockBlockExerciseFind.mockResolvedValue(threeSetBlockExercise as never)
    mockExerciseLogFind.mockResolvedValue({ id: 'log_1' } as never)
    mockExerciseLogUpdate.mockResolvedValue({} as never)
    mockSetLogFind.mockResolvedValue(null as never)
    mockSetLogCreate.mockResolvedValue({ id: 'setlog_1' } as never)
  }

  it('transitions a MISSED session to IN_PROGRESS with startedAt on first interaction', async () => {
    arrangeSetLog()
    mockSessionFind.mockResolvedValue({ id: 'session_1', workoutId: 'workout_1', status: 'MISSED' } as never)
    mockExerciseLogFind.mockResolvedValue(null as never)
    mockExerciseLogCreate.mockResolvedValue({ id: 'log_1' } as never)

    const result = await updateSetLogV2Action('session_1', 'be_1', 0, { actualReps: 10 })

    expect(result.success).toBe(true)
    expect(mockSessionUpdate).toHaveBeenCalledWith({
      where: { id: 'session_1' },
      data: { status: 'IN_PROGRESS', startedAt: expect.any(Date) },
    })
  })

  it('keeps the exercise IN_PROGRESS while prescribed sets remain', async () => {
    arrangeSetLog()
    mockSetLogFindMany.mockResolvedValue([{ setIndex: 0, actualReps: 10 }] as never)

    await updateSetLogV2Action('session_1', 'be_1', 0, { actualReps: 10 })

    expect(mockExerciseLogUpdate).toHaveBeenCalledWith({
      where: { id: 'log_1' },
      data: { status: 'IN_PROGRESS', completedAt: null },
    })
  })

  it('promotes the exercise to COMPLETED once every prescribed set is logged (guided mode)', async () => {
    // Regression: guided mode only ever wrote set logs, so the exercise log
    // stayed IN_PROGRESS and the dashboard's COMPLETED count never moved.
    arrangeSetLog()
    mockSetLogFindMany.mockResolvedValue([
      { setIndex: 0, actualReps: 10 },
      { setIndex: 1, actualReps: 10 },
      { setIndex: 2, actualReps: 8 },
    ] as never)

    await updateSetLogV2Action('session_1', 'be_1', 2, { actualReps: 8 })

    expect(mockExerciseLogUpdate).toHaveBeenCalledWith({
      where: { id: 'log_1' },
      data: { status: 'COMPLETED', completedAt: expect.any(Date) },
    })
  })

  it('marks a skipped exercise SKIPPED, never COMPLETED', async () => {
    arrangeSetLog()
    mockSetLogFindMany.mockResolvedValue([
      { setIndex: 0, actualReps: 0 },
      { setIndex: 1, actualReps: 0 },
      { setIndex: 2, actualReps: 0 },
    ] as never)

    await updateSetLogV2Action('session_1', 'be_1', 2, { actualReps: 0, notes: 'No equipment' })

    expect(mockExerciseLogUpdate).toHaveBeenCalledWith({
      where: { id: 'log_1' },
      data: { status: 'SKIPPED', completedAt: null },
    })
  })
})

describe('updateSetLogV2Action payload hardening', () => {
  function arrange() {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind.mockResolvedValue({ id: 'session_1', workoutId: 'workout_1', status: 'IN_PROGRESS' } as never)
    mockBlockExerciseFind.mockResolvedValue(threeSetBlockExercise as never)
    mockExerciseLogFind.mockResolvedValue({ id: 'log_1' } as never)
    mockExerciseLogUpdate.mockResolvedValue({} as never)
    mockSetLogFind.mockResolvedValue(null as never)
    mockSetLogFindMany.mockResolvedValue([] as never)
    mockSetLogCreate.mockResolvedValue({ id: 'setlog_1' } as never)
  }

  it('never writes a smuggled sessionExerciseLogId or unknown keys', async () => {
    arrange()

    const result = await updateSetLogV2Action('session_1', 'be_1', 0, {
      actualReps: 10,
      sessionExerciseLogId: 'victim_log',
      completed: true,
    } as never)

    expect(result.success).toBe(true)
    const data = mockSetLogCreate.mock.calls[0][0].data as Record<string, unknown>
    expect(data.sessionExerciseLogId).toBe('log_1')
    expect(data).not.toHaveProperty('completed')
    expect(data.actualReps).toBe(10)
  })

  it('strips relation ids on update too', async () => {
    arrange()
    mockSetLogFind.mockResolvedValue({ id: 'setlog_1' } as never)
    const mockSetLogUpdate = vi.mocked(prisma.setLog.update)
    mockSetLogUpdate.mockResolvedValue({ id: 'setlog_1' } as never)

    await updateSetLogV2Action('session_1', 'be_1', 0, { actualReps: 5, sessionExerciseLogId: 'victim_log' } as never)

    const data = mockSetLogUpdate.mock.calls[0][0].data as Record<string, unknown>
    expect(data).not.toHaveProperty('sessionExerciseLogId', 'victim_log')
    expect(data.sessionExerciseLogId).toBeUndefined()
  })

  it('rejects a block exercise from another workout', async () => {
    arrange()
    mockBlockExerciseFind.mockResolvedValue({
      ...threeSetBlockExercise,
      block: { type: 'NORMAL', rounds: 1, workoutId: 'other_workout' },
    } as never)

    const result = await updateSetLogV2Action('session_1', 'be_other', 0, { actualReps: 10 })

    expect(result.success).toBe(false)
    expect(mockExerciseLogCreate).not.toHaveBeenCalled()
    expect(mockSetLogCreate).not.toHaveBeenCalled()
    expect(mockSessionUpdate).not.toHaveBeenCalled()
  })

  it('rejects an unknown block exercise', async () => {
    arrange()
    mockBlockExerciseFind.mockResolvedValue(null as never)

    const result = await updateSetLogV2Action('session_1', 'be_missing', 0, { actualReps: 10 })

    expect(result.success).toBe(false)
    expect(mockSetLogCreate).not.toHaveBeenCalled()
  })

  it('rejects out-of-range values and a bad set index', async () => {
    arrange()

    expect((await updateSetLogV2Action('session_1', 'be_1', 0, { actualReps: -1 })).success).toBe(false)
    expect((await updateSetLogV2Action('session_1', 'be_1', 0, { actualRPE: 11 })).success).toBe(false)
    expect((await updateSetLogV2Action('session_1', 'be_1', -1, { actualReps: 5 })).success).toBe(false)
    expect((await updateSetLogV2Action('session_1', 'be_1', 0, { notes: 42 } as never)).success).toBe(false)
    expect(mockSetLogCreate).not.toHaveBeenCalled()
  })
})

describe('markExerciseDoneAction', () => {
  function arrangeDone() {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind.mockResolvedValue({ status: 'IN_PROGRESS' } as never)
    mockSessionUpdate.mockResolvedValue({} as never)
    mockExerciseLogFind.mockResolvedValue(null as never)
    mockExerciseLogCreate.mockResolvedValue({ id: 'log_1' } as never)
    mockSetLogFind.mockResolvedValue(null as never)
    mockSetLogCreate.mockResolvedValue({ id: 'setlog_1' } as never)
  }

  it('transitions a MISSED session to IN_PROGRESS with startedAt on first interaction', async () => {
    arrangeDone()
    mockSessionFind.mockResolvedValue({ status: 'MISSED' } as never)
    mockBlockExerciseFind.mockResolvedValue(threeSetBlockExercise as never)

    const result = await markExerciseDoneAction('session_1', 'be_1', 1, true)

    expect(result.success).toBe(true)
    expect(mockSessionUpdate).toHaveBeenCalledWith({
      where: { id: 'session_1' },
      data: { status: 'IN_PROGRESS', startedAt: expect.any(Date) },
    })
  })

  it('writes one set log per prescribed set, ignoring the client-supplied count', async () => {
    arrangeDone()
    mockBlockExerciseFind.mockResolvedValue(threeSetBlockExercise as never)

    await markExerciseDoneAction('session_1', 'be_1', 10_000, true)

    expect(mockSetLogCreate).toHaveBeenCalledTimes(3)
  })

  it('clamps an unbounded count when the prescription is missing', async () => {
    arrangeDone()
    mockBlockExerciseFind.mockResolvedValue(null as never)

    await markExerciseDoneAction('session_1', 'be_1', 10_000, true)

    expect(mockSetLogCreate).toHaveBeenCalledTimes(50)
  })
})

describe('updateExerciseActualSetsAction', () => {
  it('allows a client updating actual sets on their own session', async () => {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind.mockResolvedValue({ id: 'session_1', clientId: 'client_1' } as never)
    mockExerciseLogFind.mockResolvedValue({ id: 'log_1' } as never)
    mockExerciseLogUpdate.mockResolvedValue({} as never)

    const result = await updateExerciseActualSetsAction('session_1', 'be_1', 3)

    expect(result.success).toBe(true)
    expect(mockExerciseLogUpdate).toHaveBeenCalledWith({
      where: { id: 'log_1' },
      data: { actualSets: 3 },
    })
  })

  it("rejects updating actual sets on another client's session", async () => {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    mockSessionFind.mockResolvedValue(null as never)

    const result = await updateExerciseActualSetsAction('session_1', 'be_1', 3)

    expect(result.success).toBe(false)
    expect(mockExerciseLogFind).not.toHaveBeenCalled()
    expect(mockExerciseLogUpdate).not.toHaveBeenCalled()
  })
})
