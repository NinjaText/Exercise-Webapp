import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    workoutSessionV2: {
      updateMany: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

import { prisma } from '@/lib/prisma'
import {
  markPastDueSessionsMissed,
  MISSED_SESSION_GRACE_HOURS,
  STALE_IN_PROGRESS_HOURS,
  getClientCalendarSessions,
  getClientPastSessions,
  computeAdherenceStats,
  computeScheduleVariance,
  rescheduleSession,
} from '../session.service'

const mockUpdateMany = vi.mocked(prisma.workoutSessionV2.updateMany)
const mockFindMany = vi.mocked(prisma.workoutSessionV2.findMany)
const mockFindUnique = vi.mocked(prisma.workoutSessionV2.findUnique)
const mockUpdate = vi.mocked(prisma.workoutSessionV2.update)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('markPastDueSessionsMissed', () => {
  const now = new Date('2026-07-14T12:00:00.000Z')
  const expectedCutoff = new Date(
    now.getTime() - MISSED_SESSION_GRACE_HOURS * 60 * 60 * 1000
  )
  const expectedStaleStart = new Date(
    now.getTime() - STALE_IN_PROGRESS_HOURS * 60 * 60 * 1000
  )

  it('flips overdue SCHEDULED sessions and stale IN_PROGRESS sessions of scheduled programs to MISSED', async () => {
    mockFindMany.mockResolvedValue([{ id: 's1' }, { id: 's2' }, { id: 's3' }] as never)
    mockUpdateMany.mockResolvedValue({ count: 3 } as never)

    const result = await markPastDueSessionsMissed(now)

    expect(mockFindMany).toHaveBeenCalledWith({
      where: {
        scheduledDate: { lt: expectedCutoff },
        OR: [
          { status: 'SCHEDULED', workout: { program: { status: { not: 'ARCHIVED' } } } },
          {
            status: 'IN_PROGRESS',
            OR: [{ startedAt: null }, { startedAt: { lt: expectedStaleStart } }],
            workout: {
              program: {
                OR: [{ schedulingType: 'SCHEDULED' }, { schedulingType: null }, { schedulingType: { isSet: false } }],
              },
            },
          },
        ],
      },
      select: { id: true },
    })
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['s1', 's2', 's3'] } },
      data: { status: 'MISSED' },
    })
    expect(result).toEqual({ markedMissed: 3 })
  })

  it('computes the cutoff exactly MISSED_SESSION_GRACE_HOURS before now', async () => {
    mockFindMany.mockResolvedValue([] as never)

    await markPastDueSessionsMissed(now)

    const call = mockFindMany.mock.calls[0][0] as {
      where: { scheduledDate: { lt: Date } }
    }
    const cutoff = call.where.scheduledDate.lt
    expect(now.getTime() - cutoff.getTime()).toBe(
      MISSED_SESSION_GRACE_HOURS * 60 * 60 * 1000
    )
  })

  it("never marks a session missed before its calendar day has ended in every timezone", async () => {
    mockFindMany.mockResolvedValue([] as never)
    // Dec 4 is stored as 2026-12-04T00:00Z. At 5 pm Pacific on Dec 4 (Dec 5 01:00Z)
    // — and even at 11:59 pm in UTC-12 (Dec 5 11:59Z) — it must still be open.
    for (const at of ['2026-12-05T01:00:00.000Z', '2026-12-05T11:59:00.000Z']) {
      await markPastDueSessionsMissed(new Date(at))
      const { where } = mockFindMany.mock.calls.at(-1)![0] as { where: { scheduledDate: { lt: Date } } }
      const scheduled = new Date('2026-12-04T00:00:00.000Z')
      expect(scheduled < where.scheduledDate.lt).toBe(false)
    }
  })

  it('returns a zero count and writes nothing when nothing is overdue', async () => {
    mockFindMany.mockResolvedValue([] as never)

    const result = await markPastDueSessionsMissed(new Date())

    expect(result).toEqual({ markedMissed: 0 })
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })

  it('scopes the sweep to one client or one trainer when asked', async () => {
    mockFindMany.mockResolvedValue([] as never)

    await markPastDueSessionsMissed(now, { clientId: 'client_1' })
    expect(mockFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ clientId: 'client_1' }) })
    )

    await markPastDueSessionsMissed(now, { trainerId: 'trainer_1' })
    expect(mockFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workout: { program: { trainerId: 'trainer_1' } } }),
      })
    )
  })
})

describe('getClientPastSessions', () => {
  it('sweeps overdue sessions for the client first, then fetches sessions scheduled on/before now', async () => {
    mockFindMany.mockResolvedValue([] as never)
    await getClientPastSessions('client_1')

    // First findMany is the client-scoped missed sweep.
    expect(mockFindMany.mock.calls[0][0]).toEqual(
      expect.objectContaining({ where: expect.objectContaining({ clientId: 'client_1' }), select: { id: true } })
    )

    const call = mockFindMany.mock.calls[1][0] as {
      where: { clientId: string; scheduledDate: { lte: Date } }
      orderBy: unknown
      take: number
    }
    expect(call.where.clientId).toBe('client_1')
    expect(call.where.scheduledDate.lte).toBeInstanceOf(Date)
    expect(call.orderBy).toEqual({ scheduledDate: 'desc' })
    expect(call.take).toBe(100)
  })
})

describe('computeAdherenceStats', () => {
  it('computes counts, completion rate, and average RPE', () => {
    const stats = computeAdherenceStats([
      { status: 'COMPLETED', overallRPE: 6 },
      { status: 'COMPLETED', overallRPE: 8 },
      { status: 'MISSED', overallRPE: null },
      { status: 'SKIPPED', overallRPE: null },
    ])

    expect(stats.total).toBe(4)
    expect(stats.completed).toBe(2)
    expect(stats.missed).toBe(1)
    expect(stats.skipped).toBe(1)
    expect(stats.completionRate).toBe(50)
    expect(stats.avgRPE).toBe(7)
  })

  it('rounds average RPE to one decimal place', () => {
    const stats = computeAdherenceStats([
      { status: 'COMPLETED', overallRPE: 6 },
      { status: 'COMPLETED', overallRPE: 6 },
      { status: 'COMPLETED', overallRPE: 7 },
    ])

    expect(stats.avgRPE).toBe(6.3)
  })

  it('returns null avgRPE when no session has an RPE', () => {
    const stats = computeAdherenceStats([
      { status: 'COMPLETED', overallRPE: null },
      { status: 'MISSED', overallRPE: null },
    ])

    expect(stats.avgRPE).toBeNull()
  })

  it('returns zeroed stats for an empty session list', () => {
    const stats = computeAdherenceStats([])

    expect(stats).toEqual({
      total: 0,
      completed: 0,
      missed: 0,
      skipped: 0,
      completionRate: 0,
      avgRPE: null,
    })
  })
})

describe('computeScheduleVariance', () => {
  it("judges the completion day on the client's clock when a timezone is given", () => {
    const scheduledDate = new Date('2026-12-04T00:00:00.000Z')
    // 8 pm Dec 4 in New York is Dec 5 01:00Z — on time, not DELAYED.
    expect(computeScheduleVariance(scheduledDate, new Date('2026-12-05T01:00:00.000Z'), 'America/New_York')).toBe('ON_TIME')
    // 2 am Dec 4 in Karachi is Dec 3 21:00Z — on time, not EARLY.
    expect(computeScheduleVariance(scheduledDate, new Date('2026-12-03T21:00:00.000Z'), 'Asia/Karachi')).toBe('ON_TIME')
    // Without a zone it falls back to the UTC day.
    expect(computeScheduleVariance(scheduledDate, new Date('2026-12-05T01:00:00.000Z'))).toBe('DELAYED')
  })

  it('classifies same UTC calendar day as ON_TIME regardless of time of day', () => {
    const scheduledDate = new Date('2026-08-20T00:00:00.000Z')
    const completedAt = new Date('2026-08-20T23:59:59.000Z')
    expect(computeScheduleVariance(scheduledDate, completedAt)).toBe('ON_TIME')
  })

  it('classifies a completion on an earlier UTC calendar day as EARLY', () => {
    const scheduledDate = new Date('2026-08-20T00:00:00.000Z')
    const completedAt = new Date('2026-08-19T23:59:59.000Z')
    expect(computeScheduleVariance(scheduledDate, completedAt)).toBe('EARLY')
  })

  it('classifies a completion several days early as EARLY', () => {
    const scheduledDate = new Date('2026-08-20T00:00:00.000Z')
    const completedAt = new Date('2026-08-15T10:00:00.000Z')
    expect(computeScheduleVariance(scheduledDate, completedAt)).toBe('EARLY')
  })

  it('classifies a completion on a later UTC calendar day as DELAYED', () => {
    const scheduledDate = new Date('2026-08-20T00:00:00.000Z')
    const completedAt = new Date('2026-08-21T00:00:01.000Z')
    expect(computeScheduleVariance(scheduledDate, completedAt)).toBe('DELAYED')
  })

  it('classifies a completion several days late as DELAYED', () => {
    const scheduledDate = new Date('2026-08-20T00:00:00.000Z')
    const completedAt = new Date('2026-08-25T10:00:00.000Z')
    expect(computeScheduleVariance(scheduledDate, completedAt)).toBe('DELAYED')
  })
})

describe('getClientCalendarSessions', () => {
  it("keeps an archived program's not-started sessions off the calendar", async () => {
    mockFindMany.mockResolvedValue([] as never)
    const window = { from: new Date('2026-12-01T00:00:00.000Z'), to: new Date('2026-12-31T00:00:00.000Z') }

    await getClientCalendarSessions('client_1', window)

    const { where } = mockFindMany.mock.calls.at(-1)![0] as { where: Record<string, unknown> }
    expect(where).toMatchObject({
      clientId: 'client_1',
      OR: [{ status: { not: 'SCHEDULED' } }, { workout: { program: { status: { not: 'ARCHIVED' } } } }],
    })
  })
})

describe('rescheduleSession', () => {
  it('sets originalScheduledDate to the prior scheduledDate on first reschedule', async () => {
    mockFindUnique.mockResolvedValue({
      scheduledDate: new Date('2026-08-20T00:00:00.000Z'),
      originalScheduledDate: null,
    } as never)
    mockUpdate.mockResolvedValue({} as never)

    await rescheduleSession('session_1', new Date('2026-08-22T00:00:00.000Z'), 'coach')

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'session_1' },
      data: {
        originalScheduledDate: new Date('2026-08-20T00:00:00.000Z'),
        rescheduledBy: 'coach',
        rescheduledAt: expect.any(Date),
        scheduledDate: new Date('2026-08-22T00:00:00.000Z'),
      },
    })
  })

  it('preserves an existing originalScheduledDate on a second reschedule', async () => {
    mockFindUnique.mockResolvedValue({
      scheduledDate: new Date('2026-08-22T00:00:00.000Z'),
      originalScheduledDate: new Date('2026-08-20T00:00:00.000Z'),
    } as never)
    mockUpdate.mockResolvedValue({} as never)

    await rescheduleSession('session_1', new Date('2026-08-24T00:00:00.000Z'), 'client')

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'session_1' },
      data: expect.objectContaining({
        originalScheduledDate: new Date('2026-08-20T00:00:00.000Z'),
        rescheduledBy: 'client',
      }),
    })
  })

  it('throws when the session does not exist', async () => {
    mockFindUnique.mockResolvedValue(null as never)

    await expect(
      rescheduleSession('missing_session', new Date('2026-08-22T00:00:00.000Z'), 'system')
    ).rejects.toThrow('missing_session')
  })

  it('recomputes scheduleVariance against the new date when rescheduling a COMPLETED session', async () => {
    mockFindUnique.mockResolvedValue({
      scheduledDate: new Date('2026-08-20T00:00:00.000Z'),
      originalScheduledDate: null,
      status: 'COMPLETED',
      completedAt: new Date('2026-08-20T15:00:00.000Z'),
    } as never)
    mockUpdate.mockResolvedValue({} as never)

    await rescheduleSession('session_1', new Date('2026-08-25T00:00:00.000Z'), 'coach')

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'session_1' },
      data: expect.objectContaining({
        scheduledDate: new Date('2026-08-25T00:00:00.000Z'),
        scheduleVariance: 'EARLY',
      }),
    })
  })

  it('does not include scheduleVariance when rescheduling a non-completed session', async () => {
    mockFindUnique.mockResolvedValue({
      scheduledDate: new Date('2026-08-20T00:00:00.000Z'),
      originalScheduledDate: null,
      status: 'SCHEDULED',
      completedAt: null,
    } as never)
    mockUpdate.mockResolvedValue({} as never)

    await rescheduleSession('session_1', new Date('2026-08-22T00:00:00.000Z'), 'coach')

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'session_1' },
      data: expect.not.objectContaining({ scheduleVariance: expect.anything() }),
    })
  })
})
