import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetOrganizationList = vi.fn()
vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: vi.fn(async () => ({
    organizations: { getOrganizationList: mockGetOrganizationList },
  })),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    exercise: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    organization: { findMany: vi.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { listOrganizations, getAllExercises } from '../admin.service'

const mockFindMany = vi.mocked(prisma.exercise.findMany)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('listOrganizations', () => {
  it('lists DB organizations as id (clerkOrgId)/name pairs sorted by name, without calling Clerk', async () => {
    vi.mocked(prisma.organization.findMany).mockResolvedValue([
      { clerkOrgId: 'org_2', name: 'Downtown PT' },
      { clerkOrgId: 'org_1', name: 'Riverside Clinic' },
    ] as any)

    const result = await listOrganizations()

    expect(prisma.organization.findMany).toHaveBeenCalledWith({
      select: { clerkOrgId: true, name: true },
      orderBy: { name: 'asc' },
    })
    expect(mockGetOrganizationList).not.toHaveBeenCalled()
    expect(result).toEqual([
      { id: 'org_2', name: 'Downtown PT' },
      { id: 'org_1', name: 'Riverside Clinic' },
    ])
  })
})

describe('getAllExercises body region filtering', () => {
  it('matches exercises with any of the requested body regions (hasSome)', async () => {
    await getAllExercises({ bodyRegions: ['UPPER_BODY', 'CORE'] })
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          bodyRegion: { hasSome: ['UPPER_BODY', 'CORE'] },
        }),
      })
    )
  })

  it('omits the body region clause when no regions are requested', async () => {
    await getAllExercises({})
    const call = mockFindMany.mock.calls[0][0] as any
    expect(call.where).not.toHaveProperty('bodyRegion')
  })
})
