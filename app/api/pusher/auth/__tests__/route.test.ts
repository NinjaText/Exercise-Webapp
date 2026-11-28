import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: vi.fn() } },
}))
vi.mock('@/lib/pusher', () => ({
  pusherServer: { authorizeChannel: vi.fn() },
}))

import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { pusherServer } from '@/lib/pusher'
import { POST } from '../route'

const mockAuth = vi.mocked(auth)
const mockFindUnique = vi.mocked(prisma.user.findUnique)
const mockAuthorize = vi.mocked(pusherServer.authorizeChannel)

function makeRequest(body: Record<string, string>): Request {
  return new Request('http://localhost/api/pusher/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })
}

const me = { id: 'user_a', clerkOrgId: 'org_1', firstName: 'Alice', lastName: 'Smith', imageUrl: null }

/** First lookup is the caller (by clerkId); later ones are presence owners (by id). */
function useUsers(caller: object | null, others: Record<string, object> = {}) {
  mockFindUnique.mockImplementation((async (args: { where: { clerkId?: string; id?: string } }) =>
    args.where.clerkId ? caller : (others[args.where.id ?? ''] ?? null)) as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  mockAuth.mockResolvedValue({ userId: 'clerk_x' } as never)
  mockAuthorize.mockReturnValue({ auth: 'tok' } as never)
})

describe('POST /api/pusher/auth', () => {
  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue({ userId: null } as never)
    const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'private-thread-a-b' }))
    expect(res.status).toBe(401)
  })

  it('returns 403 for unknown channel patterns', async () => {
    useUsers(me)
    const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'public-channel' }))
    expect(res.status).toBe(403)
  })

  describe('private-thread-*', () => {
    it('returns 403 when user is not a participant in the thread channel', async () => {
      useUsers({ ...me, id: 'user_c' })
      const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'private-thread-user_a-user_b' }))
      expect(res.status).toBe(403)
    })

    it('matches participant ids exactly, not as substrings', async () => {
      useUsers({ ...me, id: 'user_' })
      const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'private-thread-user_a-user_b' }))
      expect(res.status).toBe(403)
    })

    it('authorizes a valid private thread channel when user is a participant', async () => {
      useUsers(me)
      const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'private-thread-user_a-user_b' }))
      expect(res.status).toBe(200)
      expect(mockAuthorize).toHaveBeenCalledWith('s1', 'private-thread-user_a-user_b', undefined)
    })
  })

  describe('private-inbox-* (message payloads)', () => {
    it('authorizes the owner', async () => {
      useUsers(me)
      const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'private-inbox-user_a' }))
      expect(res.status).toBe(200)
      expect(mockAuthorize).toHaveBeenCalledWith('s1', 'private-inbox-user_a', undefined)
    })

    it('refuses anyone else — even a same-org contact (their new messages must never leak)', async () => {
      useUsers(me, { user_b: { clerkOrgId: 'org_1' } })
      const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'private-inbox-user_b' }))
      expect(res.status).toBe(403)
      expect(mockAuthorize).not.toHaveBeenCalled()
    })
  })

  describe('presence-inbox-* (online status only)', () => {
    it('authorizes the owner with their presence data', async () => {
      useUsers(me)
      const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'presence-inbox-user_a' }))
      expect(res.status).toBe(200)
      expect(mockAuthorize).toHaveBeenCalledWith(
        's1',
        'presence-inbox-user_a',
        expect.objectContaining({ user_id: 'user_a' }),
      )
    })

    it('authorizes a contact in the same org', async () => {
      useUsers(me, { user_b: { clerkOrgId: 'org_1' } })
      const res = await POST(makeRequest({ socket_id: 's1', channel_name: 'presence-inbox-user_b' }))
      expect(res.status).toBe(200)
    })

    it('refuses a user from another org, an unknown owner, and an org-less caller', async () => {
      useUsers(me, { user_b: { clerkOrgId: 'org_2' } })
      expect((await POST(makeRequest({ socket_id: 's1', channel_name: 'presence-inbox-user_b' }))).status).toBe(403)
      expect((await POST(makeRequest({ socket_id: 's1', channel_name: 'presence-inbox-nobody' }))).status).toBe(403)

      useUsers({ ...me, clerkOrgId: null }, { user_b: { clerkOrgId: null } })
      expect((await POST(makeRequest({ socket_id: 's1', channel_name: 'presence-inbox-user_b' }))).status).toBe(403)
      expect(mockAuthorize).not.toHaveBeenCalled()
    })
  })
})
