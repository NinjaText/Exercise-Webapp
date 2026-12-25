import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn().mockResolvedValue({ userId: 'clerk_1' }),
}))
vi.mock('@/lib/services/invitation.service', () => ({
  getOrgInvitations: vi.fn().mockResolvedValue([
    { id: 'inv_1', email: 'pending@example.com', status: 'pending' },
  ]),
}))
vi.mock('@/lib/services/org-invitation.service', () => ({
  createOrgInvitation: vi.fn(async () => ({ ok: true, invitation: { id: 'inv_2' }, emailSent: true })),
  revokeOrgInvitation: vi.fn(async () => ({ ok: true })),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    organization: { findFirst: vi.fn() },
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'trainer_1', role: 'TRAINER', clerkOrgId: 'org_1',
        firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com',
      }),
    },
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/current-user', () => ({
  requireSuperAdmin: vi.fn().mockResolvedValue({
    id: 'admin_1', firstName: 'Ada', lastName: 'Admin', email: 'ada@example.com',
  }),
}))
vi.mock('@/lib/services/audit-log.service', () => ({
  logAudit: vi.fn(),
  deriveActorType: vi.fn(() => 'TRAINER'),
  AUDIT_ACTIONS: { USER_INVITED: 'USER_INVITED', USER_INVITE_REVOKED: 'USER_INVITE_REVOKED' },
}))

import { logAudit } from '@/lib/services/audit-log.service'
import { getOrgInvitations } from '@/lib/services/invitation.service'
import { createOrgInvitation, revokeOrgInvitation } from '@/lib/services/org-invitation.service'
import { getInvitationsAction, revokeInvitationAction, resendInvitationAction } from '../invitation-actions'

const mockLogAudit = vi.mocked(logAudit)

beforeEach(() => vi.clearAllMocks())

describe('getInvitationsAction', () => {
  it('reads the caller trainer org invitations from the DB service', async () => {
    const result = await getInvitationsAction()
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('expected success')
    expect(getOrgInvitations).toHaveBeenCalledWith('org_1')
    expect(result.data.map((i) => i.email)).toEqual(['pending@example.com'])
  })
})

describe('revokeInvitationAction', () => {
  it('revokes the invitation and logs USER_INVITE_REVOKED', async () => {
    const result = await revokeInvitationAction('inv_1', 'pending@example.com')
    expect(result.success).toBe(true)
    expect(revokeOrgInvitation).toHaveBeenCalledWith({ orgId: 'org_1', invitationId: 'inv_1' })
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'USER_INVITE_REVOKED',
      orgId: 'org_1',
      targetLabel: 'pending@example.com',
    }))
  })

  it('reports not found / already closed and skips the audit', async () => {
    vi.mocked(revokeOrgInvitation).mockResolvedValueOnce({ ok: false })
    const result = await revokeInvitationAction('inv_9', 'x@example.com')
    expect(result).toEqual({ success: false, error: 'Invitation not found or already closed' })
    expect(mockLogAudit).not.toHaveBeenCalled()
  })

  it('uses the super admin org when an admin acts for an org', async () => {
    await revokeInvitationAction('inv_1', 'pending@example.com', 'org_other')
    expect(revokeOrgInvitation).toHaveBeenCalledWith({ orgId: 'org_other', invitationId: 'inv_1' })
  })
})

describe('resendInvitationAction', () => {
  it('creates a fresh invitation as the caller and logs USER_INVITED', async () => {
    const result = await resendInvitationAction('expired@example.com')
    expect(result.success).toBe(true)
    expect(createOrgInvitation).toHaveBeenCalledWith({
      orgId: 'org_1',
      email: 'expired@example.com',
      invitedBy: { id: 'trainer_1', firstName: 'Jane', lastName: 'Doe' },
    })
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'USER_INVITED',
      orgId: 'org_1',
      targetLabel: 'expired@example.com',
    }))
  })

  it('invites as the super admin for another org and surfaces service errors', async () => {
    await resendInvitationAction('a@example.com', 'org_other')
    expect(createOrgInvitation).toHaveBeenCalledWith(expect.objectContaining({
      orgId: 'org_other',
      invitedBy: { id: 'admin_1', firstName: 'Ada', lastName: 'Admin' },
    }))
    vi.mocked(createOrgInvitation).mockResolvedValueOnce({
      ok: false, error: 'other_account', message: 'Belongs to another account.',
    })
    mockLogAudit.mockClear()
    const result = await resendInvitationAction('b@example.com')
    expect(result).toEqual({ success: false, error: 'Belongs to another account.' })
    expect(mockLogAudit).not.toHaveBeenCalled()
  })
})
