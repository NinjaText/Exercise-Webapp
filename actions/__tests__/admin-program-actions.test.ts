import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/current-user', () => ({ requireSuperAdmin: vi.fn() }))
vi.mock('@/lib/services/program.service', () => ({
  updateProgram: vi.fn(),
  assignProgram: vi.fn(),
  duplicateProgram: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: { program: { findUnique: vi.fn() }, user: { findUnique: vi.fn() } },
}))

import { requireSuperAdmin } from '@/lib/current-user'
import * as programService from '@/lib/services/program.service'
import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import {
  updateAdminProgramAction,
  assignAdminProgramAction,
} from '../admin-program-actions'

const mockRequireSuperAdmin = vi.mocked(requireSuperAdmin)
const mockUpdateProgram = vi.mocked(programService.updateProgram)
const mockAssignProgram = vi.mocked(programService.assignProgram)
const mockDuplicateProgram = vi.mocked(programService.duplicateProgram)
const mockFindUnique = vi.mocked(prisma.program.findUnique)

beforeEach(() => {
  vi.clearAllMocks()
  mockRequireSuperAdmin.mockResolvedValue({ id: 'admin_1', firstName: 'Ad', lastName: 'Min' } as any)
  mockFindUnique.mockResolvedValue({ isGlobal: false, trainerId: 'trainer_1' } as any)
})

describe('updateAdminProgramAction', () => {
  it('checks super admin, updates the program, and revalidates admin paths', async () => {
    mockUpdateProgram.mockResolvedValue({ id: 'prog_1', name: 'Updated' } as any)

    const result = await updateAdminProgramAction('prog_1', { name: 'Updated' })

    expect(mockRequireSuperAdmin).toHaveBeenCalled()
    expect(mockUpdateProgram).toHaveBeenCalledWith(
      'prog_1',
      expect.objectContaining({ name: 'Updated' })
    )
    expect(revalidatePath).toHaveBeenCalledWith('/admin/programs')
    expect(revalidatePath).toHaveBeenCalledWith('/admin/programs/prog_1')
    expect(result).toEqual({ success: true, data: { id: 'prog_1', name: 'Updated' } })
  })

  it('returns a validation error and does not call the service for an invalid daysPerWeek', async () => {
    const result = await updateAdminProgramAction('prog_1', { daysPerWeek: 0 } as any)

    expect(result.success).toBe(false)
    expect(mockUpdateProgram).not.toHaveBeenCalled()
  })

  it('returns a generic error when the service call throws', async () => {
    mockUpdateProgram.mockRejectedValue(new Error('db down'))

    const result = await updateAdminProgramAction('prog_1', { name: 'Updated' })

    expect(result).toEqual({ success: false, error: 'Failed to update program' })
  })

  it('rejects and does not call the service when the program is global', async () => {
    mockFindUnique.mockResolvedValue({ isGlobal: true } as any)

    const result = await updateAdminProgramAction('prog_1', { name: 'Updated' })

    expect(result.success).toBe(false)
    expect((result as any).error).toBeTruthy()
    expect(mockUpdateProgram).not.toHaveBeenCalled()
  })
})

describe('assignAdminProgramAction', () => {
  // The client must be an active CLIENT in the owning trainer's org.
  const users: Record<string, object> = {
    client_1: { role: 'CLIENT', clerkOrgId: 'org_1', isActive: true },
    trainer_1: { clerkOrgId: 'org_1' },
    other_org_client: { role: 'CLIENT', clerkOrgId: 'org_2', isActive: true },
    a_trainer: { role: 'TRAINER', clerkOrgId: 'org_1', isActive: true },
  }
  beforeEach(() => {
    vi.mocked(prisma.user.findUnique).mockImplementation((async (args: { where: { id: string } }) =>
      users[args.where.id] ?? null) as never)
  })

  it.each(['other_org_client', 'a_trainer', 'nobody'])('refuses clientId %s', async (clientId) => {
    const result = await assignAdminProgramAction({
      programId: 'prog_1',
      clientId,
      startDate: '2026-08-01T00:00:00.000Z',
    })
    expect(result.success).toBe(false)
    expect(mockDuplicateProgram).not.toHaveBeenCalled()
    expect(mockAssignProgram).not.toHaveBeenCalled()
  })

  it('clones the source program, assigns the clone, and revalidates admin paths', async () => {
    mockDuplicateProgram.mockResolvedValue({ id: 'copy_1' } as any)
    mockAssignProgram.mockResolvedValue({ id: 'copy_1' } as any)

    const result = await assignAdminProgramAction({
      programId: 'prog_1',
      clientId: 'client_1',
      startDate: '2026-08-01T00:00:00.000Z',
    })

    expect(mockRequireSuperAdmin).toHaveBeenCalled()
    expect(mockDuplicateProgram).toHaveBeenCalledWith('prog_1', 'trainer_1', false, { keepName: true })
    expect(mockAssignProgram).toHaveBeenCalledWith(
      'copy_1',
      'client_1',
      new Date('2026-08-01T00:00:00.000Z')
    )
    expect(revalidatePath).toHaveBeenCalledWith('/admin/programs')
    expect(revalidatePath).toHaveBeenCalledWith('/admin/programs/prog_1')
    expect(result).toEqual({ success: true, data: { id: 'copy_1' } })
  })

  it('returns a validation error and does not call the service when clientId is missing', async () => {
    const result = await assignAdminProgramAction({
      programId: 'prog_1',
      clientId: '',
      startDate: '2026-08-01T00:00:00.000Z',
    })

    expect(result.success).toBe(false)
    expect(mockAssignProgram).not.toHaveBeenCalled()
  })

  it('rejects and does not call the service when the program is global', async () => {
    mockFindUnique.mockResolvedValue({ isGlobal: true } as any)

    const result = await assignAdminProgramAction({
      programId: 'prog_1',
      clientId: 'client_1',
      startDate: '2026-08-01T00:00:00.000Z',
    })

    expect(result.success).toBe(false)
    expect((result as any).error).toBeTruthy()
    expect(mockAssignProgram).not.toHaveBeenCalled()
  })
})
