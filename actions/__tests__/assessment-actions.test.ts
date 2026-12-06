import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { organization: { findFirst: vi.fn() }, user: { findUnique: vi.fn() } } }))
vi.mock('@/lib/services/client.service', () => ({ getClientIdsForTrainer: vi.fn() }))
vi.mock('@/lib/services/outcome.service', () => ({
  recordAssessment: vi.fn(),
  getAssessmentById: vi.fn(),
  updateAssessment: vi.fn(),
  deleteAssessment: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { getClientIdsForTrainer } from '@/lib/services/client.service'
import * as outcomeService from '@/lib/services/outcome.service'
import { createAssessmentAction, updateAssessmentAction, deleteAssessmentAction } from '../assessment-actions'

const mockAuth = vi.mocked(auth)
const mockUserFind = vi.mocked(prisma.user.findUnique)
const mockGetClientIds = vi.mocked(getClientIdsForTrainer)
const mockRecordAssessment = vi.mocked(outcomeService.recordAssessment)

const dbTrainer = { id: 'trainer_1', clerkId: 'clerk_1', role: 'TRAINER' }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createAssessmentAction', () => {
  it('allows a trainer recording an assessment for a roster client', async () => {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbTrainer as never)
    mockGetClientIds.mockResolvedValue(['client_1'])
    mockRecordAssessment.mockResolvedValue({ id: 'assessment_1' } as never)

    const result = await createAssessmentAction({
      clientId: 'client_1',
      assessmentType: 'weight',
      value: 150,
      unit: 'lbs',
    })

    expect(result.success).toBe(true)
  })

  it('rejects a trainer recording an assessment for a non-roster client', async () => {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbTrainer as never)
    mockGetClientIds.mockResolvedValue(['someone_else'])

    const result = await createAssessmentAction({
      clientId: 'client_1',
      assessmentType: 'weight',
      value: 150,
      unit: 'lbs',
    })

    expect(result.success).toBe(false)
    expect(mockRecordAssessment).not.toHaveBeenCalled()
  })
})

describe('update/deleteAssessmentAction', () => {
  const dbClient = { id: 'client_1', clerkId: 'clerk_c', role: 'CLIENT' }
  const trainerRecorded = { id: 'a1', clientId: 'client_1', assessedById: 'trainer_1', assessmentType: 'weight' }
  const selfRecorded = { id: 'a2', clientId: 'client_1', assessedById: null, assessmentType: 'weight' }

  beforeEach(() => {
    mockAuth.mockResolvedValue({ userId: 'clerk_c' } as never)
    mockUserFind.mockResolvedValue(dbClient as never)
    vi.mocked(outcomeService.updateAssessment).mockResolvedValue({ id: 'x' } as never)
  })

  it('refuses a client editing or deleting a trainer-recorded assessment', async () => {
    vi.mocked(outcomeService.getAssessmentById).mockResolvedValue(trainerRecorded as never)
    expect(await updateAssessmentAction('a1', { value: 140 })).toEqual({ success: false, error: 'Assessment not found' })
    expect(await deleteAssessmentAction('a1')).toEqual({ success: false, error: 'Assessment not found' })
    expect(outcomeService.updateAssessment).not.toHaveBeenCalled()
    expect(outcomeService.deleteAssessment).not.toHaveBeenCalled()
  })

  it('lets a client edit and delete their own self-recorded assessment', async () => {
    vi.mocked(outcomeService.getAssessmentById).mockResolvedValue(selfRecorded as never)
    expect((await updateAssessmentAction('a2', { value: 140 })).success).toBe(true)
    expect((await deleteAssessmentAction('a2')).success).toBe(true)
  })

  it('lets the trainer edit and delete a roster client\'s assessment', async () => {
    mockAuth.mockResolvedValue({ userId: 'clerk_1' } as never)
    mockUserFind.mockResolvedValue(dbTrainer as never)
    mockGetClientIds.mockResolvedValue(['client_1'])
    vi.mocked(outcomeService.getAssessmentById).mockResolvedValue(trainerRecorded as never)
    expect((await updateAssessmentAction('a1', { value: 140 })).success).toBe(true)
    expect((await deleteAssessmentAction('a1')).success).toBe(true)
  })
})
