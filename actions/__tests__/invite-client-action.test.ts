import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn().mockResolvedValue({ userId: 'clerk_1' }),
}))
vi.mock('@/lib/services/org-invitation.service', () => ({
  createOrgInvitation: vi.fn(async () => ({ ok: true, invitation: { id: 'inv_1' }, emailSent: true })),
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
vi.mock('@/lib/current-user', () => ({ isSuperAdmin: vi.fn(async () => false) }))
vi.mock('@/lib/billing/client-limit', () => ({
  checkClientLimit: vi.fn(async () => ({ ok: true, limit: 10, used: 0, remaining: 10 })),
}))
vi.mock('@/lib/services/audit-log.service', () => ({
  logAudit: vi.fn(),
  deriveActorType: vi.fn(() => 'TRAINER'),
  AUDIT_ACTIONS: { USER_INVITED: 'USER_INVITED' },
}))

import { logAudit } from '@/lib/services/audit-log.service'
import { inviteClientAction } from '../invite-client-action'
import { checkClientLimit } from '@/lib/billing/client-limit'
import { createOrgInvitation } from '@/lib/services/org-invitation.service'

const mockLogAudit = vi.mocked(logAudit)

beforeEach(() => vi.clearAllMocks())

it('creates a DB invitation with profile + inviter and logs USER_INVITED', async () => {
  const result = await inviteClientAction({
    email: ' Client@Example.com ', firstName: ' Cy ', lastName: '', phone: '555',
  })
  expect(result).toMatchObject({ success: true, data: { email: 'client@example.com' } })
  expect(createOrgInvitation).toHaveBeenCalledWith({
    orgId: 'org_1',
    email: 'client@example.com',
    invitedBy: { id: 'trainer_1', firstName: 'Jane', lastName: 'Doe' },
    profile: { firstName: 'Cy', lastName: undefined, phone: '555' },
  })
  expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
    action: 'USER_INVITED',
    orgId: 'org_1',
    targetLabel: 'client@example.com',
  }))
})

it('surfaces the service error message and skips the audit', async () => {
  vi.mocked(createOrgInvitation).mockResolvedValueOnce({
    ok: false, error: 'already_member', message: 'This person is already a member.',
  })
  const result = await inviteClientAction('client@example.com')
  expect(result).toEqual({ success: false, error: 'This person is already a member.' })
  expect(mockLogAudit).not.toHaveBeenCalled()
})

it('refuses past the plan client limit without creating an invitation', async () => {
  vi.mocked(checkClientLimit).mockResolvedValueOnce({
    ok: false, limit: 10, used: 10, remaining: 0, plan: 'STARTER',
    error: 'Your Starter plan includes up to 10 active clients', upgradeHref: '/settings/billing',
  })
  const result = await inviteClientAction('client@example.com')
  expect(result).toMatchObject({ success: false, code: 'client_limit', upgradeHref: '/settings/billing' })
  expect(createOrgInvitation).not.toHaveBeenCalled()
  expect(mockLogAudit).not.toHaveBeenCalled()
})
