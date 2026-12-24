import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn().mockResolvedValue({ userId: 'clerk_1' }),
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
  isSuperAdmin: vi.fn(async () => false),
  requireSuperAdmin: vi.fn(),
}))
vi.mock('@/lib/billing/client-limit', () => ({
  checkClientLimit: vi.fn(async () => ({ ok: true, limit: 10, used: 0, remaining: 10 })),
}))
vi.mock('@/lib/services/audit-log.service', () => ({
  logAudit: vi.fn(),
  deriveActorType: vi.fn(() => 'TRAINER'),
  AUDIT_ACTIONS: { USER_INVITED: 'USER_INVITED' },
}))
vi.mock('@/lib/services/org-invitation.service', () => ({
  createOrgInvitation: vi.fn(async () => ({ ok: true, invitation: { id: 'inv' }, emailSent: true })),
}))

import { logAudit } from '@/lib/services/audit-log.service'
import { createOrgInvitation } from '@/lib/services/org-invitation.service'
import { bulkInviteAction } from '../bulk-invite-action'

beforeEach(() => vi.clearAllMocks())

describe('bulkInviteAction', () => {
  it('creates a DB invitation per unique email, mapping failures per row, auditing successes only', async () => {
    vi.mocked(createOrgInvitation)
      .mockResolvedValueOnce({ ok: true, invitation: { id: 'a' } as never, emailSent: true })
      .mockResolvedValueOnce({ ok: false, error: 'already_member', message: 'This person is already a member.' })
      .mockRejectedValueOnce(new Error('boom'))
    const result = await bulkInviteAction(['a@x.com', 'b@x.com', 'b@x.com', 'c@x.com'])
    expect(result).toEqual({
      success: true,
      results: [
        { email: 'a@x.com', success: true },
        { email: 'b@x.com', success: false, error: 'This person is already a member.' },
        { email: 'c@x.com', success: false, error: 'boom' },
      ],
    })
    expect(createOrgInvitation).toHaveBeenCalledWith({
      orgId: 'org_1', email: 'a@x.com',
      invitedBy: { id: 'trainer_1', firstName: 'Jane', lastName: 'Doe' },
    })
    expect(logAudit).toHaveBeenCalledTimes(1)
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'USER_INVITED', targetLabel: 'a@x.com' }))
  })

  it('normalizes emails before de-duplicating, so case/space variants send one invite', async () => {
    const result = await bulkInviteAction(['A@x.com', ' a@x.com ', 'a@x.com'])
    expect(createOrgInvitation).toHaveBeenCalledTimes(1)
    expect(createOrgInvitation).toHaveBeenCalledWith(expect.objectContaining({ email: 'a@x.com' }))
    expect(result).toEqual({ success: true, results: [{ email: 'a@x.com', success: true }] })
  })
})
