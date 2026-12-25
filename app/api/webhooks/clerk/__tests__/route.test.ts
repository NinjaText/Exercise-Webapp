import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('svix', () => ({
  Webhook: vi.fn().mockImplementation(function () {
    return {
      verify: vi.fn((body: string) => JSON.parse(body)),
    }
  }),
}))
vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Map([
    ['svix-id', 'id'],
    ['svix-timestamp', 'ts'],
    ['svix-signature', 'sig'],
  ])),
}))
vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: vi.fn(),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { deleteMany: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
    organization: { updateMany: vi.fn(), findUnique: vi.fn() },
    orgInvitation: { findFirst: vi.fn() },
  },
}))
vi.mock('@/lib/services/user-deletion.service', () => ({
  deleteUserData: vi.fn(),
  findDeletionBlockers: vi.fn(),
  cancelTrainerBillingForDeletion: vi.fn(),
}))

vi.mock('@/lib/services/member-billing.service', () => ({ cancelMemberBillingForDeletion: vi.fn() }))
vi.mock('@/lib/services/org-invitation.service', () => ({ acceptOrgInvitation: vi.fn() }))

process.env.CLERK_WEBHOOK_SECRET = 'test_secret'

import { prisma } from '@/lib/prisma'
import { deleteUserData, findDeletionBlockers, cancelTrainerBillingForDeletion } from '@/lib/services/user-deletion.service'
import { clerkClient } from '@clerk/nextjs/server'
import { acceptOrgInvitation } from '@/lib/services/org-invitation.service'
import { cancelMemberBillingForDeletion } from '@/lib/services/member-billing.service'
import { POST } from '../route'

const mockFindUnique = vi.mocked(prisma.user.findUnique)
const mockAuditCreate = vi.mocked(prisma.auditLog.create)
const mockDeleteUserData = vi.mocked(deleteUserData)
const mockFindBlockers = vi.mocked(findDeletionBlockers)

beforeEach(() => {
  vi.clearAllMocks()
  mockFindBlockers.mockResolvedValue([])
})

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/webhooks/clerk', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

describe('session webhook events', () => {
  it('logs LOGIN on session.created for a known user', async () => {
    mockFindUnique.mockResolvedValue({
      id: 'user_1',
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      role: 'TRAINER',
      clerkOrgId: 'org_1',
    } as never)

    await POST(makeRequest({ type: 'session.created', data: { user_id: 'clerk_1' } }))

    expect(mockAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'user_1',
        actorType: 'TRAINER',
        action: 'LOGIN',
        orgId: 'org_1',
      }),
    })
  })

  it('logs LOGOUT on session.ended', async () => {
    mockFindUnique.mockResolvedValue({
      id: 'user_1',
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      role: 'TRAINER',
      clerkOrgId: null,
    } as never)

    await POST(makeRequest({ type: 'session.ended', data: { user_id: 'clerk_1' } }))

    expect(mockAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'LOGOUT' }),
    })
  })

  it('does nothing when the user is not found locally', async () => {
    mockFindUnique.mockResolvedValue(null)
    await POST(makeRequest({ type: 'session.created', data: { user_id: 'unknown' } }))
    expect(mockAuditCreate).not.toHaveBeenCalled()
  })
})

describe('user.deleted webhook event', () => {
  it('routes a user.deleted event through deleteUserData', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    mockDeleteUserData.mockResolvedValue(undefined)

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(mockFindUnique).toHaveBeenCalledWith({ where: { clerkId: 'clerk_1' }, select: { id: true } })
    expect(mockDeleteUserData).toHaveBeenCalledWith('user_1')
    expect(res.status).toBe(200)
  })

  it('is a no-op when no local user matches the Clerk id', async () => {
    mockFindUnique.mockResolvedValue(null)

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_unknown' } }))

    expect(mockDeleteUserData).not.toHaveBeenCalled()
    expect(res.status).toBe(200)
  })

  it('returns 500 without deleting the row when cleanup fails', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    mockDeleteUserData.mockRejectedValue(new Error('db down'))

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(res.status).toBe(500)
  })

  it('checks deletion blockers before destroying anything', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    mockDeleteUserData.mockResolvedValue(undefined)

    await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(mockFindBlockers).toHaveBeenCalledWith('user_1', { includeActiveClients: false })
    expect(mockFindBlockers.mock.invocationCallOrder[0]).toBeLessThan(
      mockDeleteUserData.mock.invocationCallOrder[0]
    )
  })

  // deleteUserData deletes leaf-first and only trips the restrict on the user
  // row at the end, so running it on a blocked user would destroy health data
  // and then fail. Nothing must be deleted, and a retry cannot help, so the
  // event is acked rather than redelivered forever.
  it('deletes nothing and acks with 200 when a blocker is present', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    mockFindBlockers.mockResolvedValue([
      { code: 'CLIENT_SUBSCRIPTIONS', count: 1, message: 'this client has 1 billing subscription(s) on file. Cancel them first.' },
    ])

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(mockDeleteUserData).not.toHaveBeenCalled()
    expect(res.status).toBe(200)
  })

  it('cancels club member billing before deleting any data', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    mockDeleteUserData.mockResolvedValue(undefined)

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(res.status).toBe(200)
    expect(cancelMemberBillingForDeletion).toHaveBeenCalledWith('user_1')
    expect(vi.mocked(cancelMemberBillingForDeletion).mock.invocationCallOrder[0]).toBeLessThan(
      mockDeleteUserData.mock.invocationCallOrder[0]
    )
  })

  it('deletes nothing and returns 500 (Svix retries) when Stripe cancellation fails', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    vi.mocked(cancelMemberBillingForDeletion).mockRejectedValueOnce(new Error('stripe down'))

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(mockDeleteUserData).not.toHaveBeenCalled()
    expect(res.status).toBe(500)
  })

  it('cancels the trainer platform subscription before deleting any data', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    mockDeleteUserData.mockResolvedValue(undefined)

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(res.status).toBe(200)
    expect(cancelTrainerBillingForDeletion).toHaveBeenCalledWith('user_1')
    expect(vi.mocked(cancelTrainerBillingForDeletion).mock.invocationCallOrder[0]).toBeLessThan(
      mockDeleteUserData.mock.invocationCallOrder[0]
    )
  })

  it('deletes nothing and returns 500 when the trainer subscription cancel fails', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    vi.mocked(cancelTrainerBillingForDeletion).mockRejectedValueOnce(new Error('stripe down'))

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(mockDeleteUserData).not.toHaveBeenCalled()
    expect(res.status).toBe(500)
  })

  it('returns 500 when the blocker lookup itself fails, so Svix retries', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user_1' } as never)
    mockFindBlockers.mockRejectedValue(new Error('db down'))

    const res = await POST(makeRequest({ type: 'user.deleted', data: { id: 'clerk_1' } }))

    expect(mockDeleteUserData).not.toHaveBeenCalled()
    expect(res.status).toBe(500)
  })
})

describe('user.updated webhook event', () => {
  it('syncs the primary email address, not the first one in the list', async () => {
    await POST(
      makeRequest({
        type: 'user.updated',
        data: {
          id: 'clerk_1',
          image_url: 'https://img.clerk.com/a.png',
          primary_email_address_id: 'e_2',
          email_addresses: [
            { id: 'e_1', email_address: 'old@example.com' },
            { id: 'e_2', email_address: 'new@example.com' },
          ],
        },
      })
    )

    expect(vi.mocked(prisma.user.updateMany)).toHaveBeenCalledWith({
      where: { clerkId: 'clerk_1' },
      data: { imageUrl: 'https://img.clerk.com/a.png', email: 'new@example.com' },
    })
  })
})

describe('organizationMembership.created (TRANSITIONAL clerk-org-invites)', () => {
  const membershipEvent = {
    type: 'organizationMembership.created',
    data: { organization: { id: 'org_club' }, public_user_data: { user_id: 'clerk_1' } },
  }
  const clerkUser = (publicMetadata: unknown = {}) => ({
    emailAddresses: [
      { id: 'e1', emailAddress: 'M@Example.com' },
      { id: 'e2', emailAddress: 'other@example.com' },
    ],
    primaryEmailAddressId: 'e1',
    publicMetadata,
  })

  beforeEach(() => {
    vi.mocked(clerkClient).mockResolvedValue({
      users: { getUser: vi.fn().mockResolvedValue(clerkUser()) },
    } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null as never)
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(null as never)
  })

  it('accepts a matching copied invite', async () => {
    vi.mocked(prisma.orgInvitation.findFirst).mockResolvedValue({ id: 'inv_1' } as never)
    vi.mocked(acceptOrgInvitation).mockResolvedValue({ ok: true, userId: 'u1', onboarded: false })

    const res = await POST(makeRequest(membershipEvent))

    expect(res.status).toBe(200)
    expect(prisma.orgInvitation.findFirst).toHaveBeenCalledWith({
      where: {
        clerkOrgId: 'org_club',
        email: { in: ['m@example.com', 'other@example.com'] },
        status: 'PENDING',
      },
      orderBy: { createdAt: 'desc' },
    })
    expect(acceptOrgInvitation).toHaveBeenCalledWith({ invitationId: 'inv_1', clerkUserId: 'clerk_1' })
  })

  it('does nothing without a matching invite', async () => {
    vi.mocked(prisma.orgInvitation.findFirst).mockResolvedValue(null as never)

    const res = await POST(makeRequest(membershipEvent))

    expect(res.status).toBe(200)
    expect(acceptOrgInvitation).not.toHaveBeenCalled()
    expect(prisma.user.upsert).not.toHaveBeenCalled()
  })

  it('acks 200 and warns when the invite is refused', async () => {
    vi.mocked(prisma.orgInvitation.findFirst).mockResolvedValue({ id: 'inv_1' } as never)
    vi.mocked(acceptOrgInvitation).mockResolvedValue({ ok: false, reason: 'email_mismatch' })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const res = await POST(makeRequest(membershipEvent))

    expect(res.status).toBe(200)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('email_mismatch'))
    warn.mockRestore()
  })

  it('ignores a Clerk user flagged houseCoach', async () => {
    vi.mocked(clerkClient).mockResolvedValue({
      users: { getUser: vi.fn().mockResolvedValue(clerkUser({ houseCoach: true })) },
    } as never)

    const res = await POST(makeRequest(membershipEvent))

    expect(res.status).toBe(200)
    expect(prisma.orgInvitation.findFirst).not.toHaveBeenCalled()
    expect(acceptOrgInvitation).not.toHaveBeenCalled()
  })

  it('ignores a house coach identified only by the DB link', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'u_hc', clerkOrgId: 'org_club' } as never)
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({ clerkOrgId: 'org_club', houseCoachUserId: 'u_hc' } as never)

    await POST(makeRequest(membershipEvent))

    expect(acceptOrgInvitation).not.toHaveBeenCalled()
  })
})

describe('removed Clerk org events no longer write', () => {
  it('organization.updated does nothing', async () => {
    const res = await POST(makeRequest({ type: 'organization.updated', data: { id: 'org_1', name: 'New Name' } }))
    expect(res.status).toBe(200)
    expect(prisma.organization.updateMany).not.toHaveBeenCalled()
  })

  it('organizationMembership.deleted does nothing', async () => {
    const res = await POST(
      makeRequest({
        type: 'organizationMembership.deleted',
        data: { organization: { id: 'org_club' }, public_user_data: { user_id: 'clerk_member' } },
      })
    )
    expect(res.status).toBe(200)
    expect(prisma.user.updateMany).not.toHaveBeenCalled()
  })
})

describe('house coach user.updated is ignored', () => {
  it('user.updated for a houseCoach user does not overwrite the row (image, email)', async () => {
    const res = await POST(
      makeRequest({
        type: 'user.updated',
        data: {
          id: 'clerk_hc',
          image_url: 'https://img.clerk.com/default.png',
          public_metadata: { houseCoach: true },
          primary_email_address_id: 'e1',
          email_addresses: [{ id: 'e1', email_address: 'house-coach+org_club@x.com' }],
        },
      })
    )

    expect(res.status).toBe(200)
    expect(prisma.user.updateMany).not.toHaveBeenCalled()
  })
})
