import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/org-capabilities.server', async () => {
  const { getOrgCapabilities } = await vi.importActual<typeof import('@/lib/org-capabilities')>('@/lib/org-capabilities')
  return { getCapabilitiesForUser: vi.fn(async () => getOrgCapabilities(null)), canCoachInteract: vi.fn(async () => true), filterCoachableClientIds: vi.fn(async (_t: unknown, ids: string[]) => ids) }
})
vi.mock('@/lib/services/message.service', () => ({
  sendMessage: vi.fn(),
  markRead: vi.fn(),
}))
vi.mock('@/lib/services/client.service', () => ({
  getClientIdsForTrainer: vi.fn(),
}))
vi.mock('@/lib/clubs/acting-admin-for', () => ({ getActingAdminFor: vi.fn(async () => null) }))
vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: { organization: { findFirst: vi.fn() }, user: { findUnique: vi.fn() }, message: { create: vi.fn(), updateMany: vi.fn() } },
}))
vi.mock('@/lib/pusher', () => ({ pusherServer: { trigger: vi.fn() } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/services/notification.service', () => ({
  notifyUser: vi.fn().mockResolvedValue(undefined),
  NOTIFICATION_TYPES: { NEW_MESSAGE: 'NEW_MESSAGE' },
}))

import { auth } from '@clerk/nextjs/server'
import { canCoachInteract } from '@/lib/org-capabilities.server'
import { MESSAGING_UNAVAILABLE } from '@/lib/org-capabilities'
import { getActingAdminFor } from '@/lib/clubs/acting-admin-for'
import { prisma } from '@/lib/prisma'
import { pusherServer } from '@/lib/pusher'
import * as messageService from '@/lib/services/message.service'
import { getClientIdsForTrainer } from '@/lib/services/client.service'
import {
  sendMessageAction,
  markMessagesReadAction,
  sendBroadcastMessageAction,
} from '../message-actions'

const mockAuth = vi.mocked(auth)
const mockFindUnique = vi.mocked(prisma.user.findUnique)
const mockUpdateMany = vi.mocked(prisma.message.updateMany)
const mockTrigger = vi.mocked(pusherServer.trigger)
const mockSendMessage = vi.mocked(messageService.sendMessage)
const mockMarkRead = vi.mocked(messageService.markRead)
const mockGetClientIds = vi.mocked(getClientIdsForTrainer)

beforeEach(() => vi.clearAllMocks())

const baseMessage = {
  id: 'msg_1',
  senderId: 'sender_id',
  recipientId: 'recipient_id',
  content: 'Hello',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  sender: { firstName: 'Alice', lastName: 'Smith', imageUrl: null },
  recipient: { firstName: 'Bob', lastName: 'Jones', imageUrl: null },
}

describe('sendMessageAction house coach attribution', () => {
  beforeEach(() => {
    mockAuth.mockResolvedValue({ userId: 'clerk_hc' } as any)
    mockFindUnique.mockResolvedValue({ id: 'hc', clerkId: 'clerk_hc', role: 'TRAINER', firstName: 'C', lastName: 'C', isActive: true } as any)
    mockSendMessage.mockResolvedValue(baseMessage as any)
    mockTrigger.mockResolvedValue({} as any)
  })

  it('refuses a house coach with no admin marker (stale session)', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce({ id: 'club_1' } as never)
    const result = await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    expect(result).toEqual({ success: false, error: 'User not found' })
    expect(prisma.organization.findFirst).toHaveBeenCalledWith({ where: { houseCoachUserId: 'hc' }, select: { id: true } })
    expect(mockSendMessage).not.toHaveBeenCalled()
  })

  it('stores sentByAdminId when an admin is operating the house coach', async () => {
    vi.mocked(getActingAdminFor).mockResolvedValueOnce({ adminUserId: 'admin_1', adminName: 'Ada Admin' } as any)
    await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    expect(mockSendMessage).toHaveBeenCalledWith(expect.objectContaining({ sentByAdminId: 'admin_1' }))
  })

  it('never puts sentByAdminId on the Pusher payload', async () => {
    vi.mocked(getActingAdminFor).mockResolvedValueOnce({ adminUserId: 'admin_1', adminName: 'Ada Admin' } as any)
    mockSendMessage.mockResolvedValue({ ...baseMessage, sentByAdminId: 'admin_1' } as any)
    await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    await new Promise((r) => setTimeout(r, 0))
    for (const call of mockTrigger.mock.calls) expect(JSON.stringify(call[2])).not.toContain('admin_1')
  })

  it('stores null for a normal sender', async () => {
    await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    expect(mockSendMessage).toHaveBeenCalledWith(expect.objectContaining({ sentByAdminId: null }))
  })
})

describe('sendMessageAction', () => {
  beforeEach(() => {
    mockAuth.mockResolvedValue({ userId: 'clerk_123' } as any)
    mockFindUnique.mockResolvedValue({ id: 'sender_id', firstName: 'Alice', lastName: 'Smith', imageUrl: null } as any)
    mockSendMessage.mockResolvedValue(baseMessage as any)
    mockTrigger.mockResolvedValue({} as any)
  })

  it('saves the message and returns success', async () => {
    const result = await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    expect(result.success).toBe(true)
    expect(mockSendMessage).toHaveBeenCalledOnce()
  })

  it('refuses a removed club trainer (inactive, no org) even though canCoachInteract would allow the pair', async () => {
    mockFindUnique.mockResolvedValue({ id: 'sender_id', role: 'TRAINER', clerkOrgId: null, isActive: false } as any)
    const result = await sendMessageAction({ recipientId: 'coached_member', content: 'Hello' })
    expect(result).toEqual({ success: false, error: 'User not found' })
    expect(mockSendMessage).not.toHaveBeenCalled()
  })

  it('fires a new-message event on the thread channel', async () => {
    await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    // Allow the fire-and-forget Promise.all to resolve
    await new Promise((r) => setTimeout(r, 0))
    const threadTrigger = mockTrigger.mock.calls.find((c) => (c[0] as string).startsWith('private-thread-'))
    expect(threadTrigger).toBeDefined()
    expect(threadTrigger![1]).toBe('new-message')
    expect(threadTrigger![2]).toMatchObject({ id: 'msg_1', content: 'Hello' })
  })

  it('refuses any sender the pair rule rejects — including a trainer-org client (cross-org fix)', async () => {
    mockFindUnique.mockResolvedValue({ id: 'sender_id', role: 'CLIENT', clerkOrgId: 'org_t', firstName: 'A', lastName: 'S' } as any)
    vi.mocked(canCoachInteract).mockResolvedValueOnce(false)
    const result = await sendMessageAction({ recipientId: 'stranger_in_other_org', content: 'Hello' })
    expect(result).toEqual({ success: false, error: MESSAGING_UNAVAILABLE })
    expect(canCoachInteract).toHaveBeenCalledWith(expect.objectContaining({ id: 'sender_id' }), 'stranger_in_other_org')
    expect(mockSendMessage).not.toHaveBeenCalled()
  })

  it('fires a new-message event on the recipients private inbox channel (never the presence channel)', async () => {
    await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    await new Promise((r) => setTimeout(r, 0))
    expect(mockTrigger.mock.calls.some((c) => (c[0] as string).startsWith('presence-'))).toBe(false)
  })

  it('fires a new-message event on the recipients inbox channel', async () => {
    await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    await new Promise((r) => setTimeout(r, 0))
    const inboxTrigger = mockTrigger.mock.calls.find((c) => c[0] === 'private-inbox-recipient_id')
    expect(inboxTrigger).toBeDefined()
    expect(inboxTrigger![1]).toBe('new-message')
  })

  it('still returns success when Pusher trigger throws', async () => {
    mockTrigger.mockRejectedValue(new Error('Pusher unavailable'))
    const result = await sendMessageAction({ recipientId: 'recipient_id', content: 'Hello' })
    expect(result.success).toBe(true)
  })
})

describe('markMessagesReadAction', () => {
  it('fires a messages-read event on the thread channel', async () => {
    mockAuth.mockResolvedValue({ userId: 'clerk_123' } as any)
    mockFindUnique.mockResolvedValue({ id: 'reader_id' } as any)
    mockUpdateMany.mockResolvedValue({ count: 2 } as any)
    mockMarkRead.mockResolvedValue({ count: 2 } as any)
    mockTrigger.mockResolvedValue({} as any)

    await markMessagesReadAction('sender_id')
    await new Promise((r) => setTimeout(r, 0))

    const call = mockTrigger.mock.calls.find((c) => (c[0] as string).startsWith('private-thread-'))
    expect(call).toBeDefined()
    expect(call![1]).toBe('messages-read')
    expect(call![2]).toEqual({ readByUserId: 'reader_id' })
  })
})

describe('sendBroadcastMessageAction', () => {
  beforeEach(() => {
    mockAuth.mockResolvedValue({ userId: 'clerk_trainer' } as any)
    mockFindUnique.mockResolvedValue({ id: 'trainer_id', role: 'TRAINER' } as any)
    mockGetClientIds.mockResolvedValue(['client_1', 'client_2', 'client_3'])
    mockSendMessage.mockImplementation(
      async ({ recipientId, content }: any) =>
        ({ ...baseMessage, senderId: 'trainer_id', recipientId, content }) as any,
    )
    mockTrigger.mockResolvedValue({} as any)
  })

  it('rejects non-trainers', async () => {
    mockFindUnique.mockResolvedValue({ id: 'client_id', role: 'CLIENT' } as any)
    const result = await sendBroadcastMessageAction({ recipientIds: ['client_1'], content: 'Hi' })
    expect(result.success).toBe(false)
    expect(mockSendMessage).not.toHaveBeenCalled()
  })

  it('sends to each selected recipient in the roster', async () => {
    const result = await sendBroadcastMessageAction({
      recipientIds: ['client_1', 'client_2'],
      content: 'Hello team',
    })
    expect(result.success).toBe(true)
    expect(result.success && result.sentCount).toBe(2)
    expect(mockSendMessage).toHaveBeenCalledTimes(2)
  })

  it('drops recipient ids that are not in the trainer roster', async () => {
    const result = await sendBroadcastMessageAction({
      recipientIds: ['client_1', 'not_my_client'],
      content: 'Hello',
    })
    expect(result.success).toBe(true)
    expect(result.success && result.sentCount).toBe(1)
    expect(mockSendMessage).toHaveBeenCalledOnce()
    expect(mockSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'client_1' }),
    )
  })

  it('resolves the full roster server-side when sendToAll is set', async () => {
    const result = await sendBroadcastMessageAction({ sendToAll: true, content: 'Hi all' })
    expect(result.success).toBe(true)
    expect(result.success && result.sentCount).toBe(3)
    expect(mockSendMessage).toHaveBeenCalledTimes(3)
  })

  it('fails when no valid recipients resolve', async () => {
    const result = await sendBroadcastMessageAction({
      recipientIds: ['not_my_client'],
      content: 'Hi',
    })
    expect(result.success).toBe(false)
    expect(mockSendMessage).not.toHaveBeenCalled()
  })

  it('fires new-message events for each delivered message', async () => {
    await sendBroadcastMessageAction({ recipientIds: ['client_1', 'client_2'], content: 'Hi' })
    await new Promise((r) => setTimeout(r, 0))
    const inbox1 = mockTrigger.mock.calls.find((c) => c[0] === 'private-inbox-client_1')
    const inbox2 = mockTrigger.mock.calls.find((c) => c[0] === 'private-inbox-client_2')
    expect(inbox1).toBeDefined()
    expect(inbox2).toBeDefined()
  })
})
