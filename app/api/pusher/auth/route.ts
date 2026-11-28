import { activeUserOnly } from "@/lib/auth/active-user"
import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { pusherServer } from '@/lib/pusher'

const THREAD_PREFIX = 'private-thread-'
const INBOX_PREFIX = 'private-inbox-'
const PRESENCE_PREFIX = 'presence-inbox-'

export async function POST(req: Request) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const dbUser = activeUserOnly(await prisma.user.findUnique({ where: { clerkId: userId } }))
  if (!dbUser) return NextResponse.json({ error: 'User not found' }, { status: 401 })

  const params = new URLSearchParams(await req.text())
  const socketId = params.get('socket_id')
  const channelName = params.get('channel_name')
  if (!socketId || !channelName) {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }

  const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  let presenceData: { user_id: string; user_info: object } | undefined

  if (channelName.startsWith(THREAD_PREFIX)) {
    // Channel format: private-thread-{idA}-{idB} (IDs sorted). The caller must
    // be one of the two participants — exact id match, not a substring.
    const participants = channelName.slice(THREAD_PREFIX.length).split('-')
    if (participants.length !== 2 || !participants.includes(dbUser.id)) return forbidden()
  } else if (channelName.startsWith(INBOX_PREFIX)) {
    // Message payloads: only the inbox owner may subscribe.
    if (channelName.slice(INBOX_PREFIX.length) !== dbUser.id) return forbidden()
  } else if (channelName.startsWith(PRESENCE_PREFIX)) {
    // Online status only (no message data). A user joins their own channel;
    // a contact in the same org may watch it for the online dot.
    const ownerId = channelName.slice(PRESENCE_PREFIX.length)
    if (ownerId !== dbUser.id) {
      if (!dbUser.clerkOrgId) return forbidden()
      const owner = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { clerkOrgId: true },
      }).catch(() => null)
      if (!owner || owner.clerkOrgId !== dbUser.clerkOrgId) return forbidden()
    }
    presenceData = {
      user_id: dbUser.id,
      user_info: {
        firstName: dbUser.firstName,
        lastName: dbUser.lastName,
        imageUrl: dbUser.imageUrl,
      },
    }
  } else {
    return forbidden()
  }

  const authResponse = pusherServer.authorizeChannel(socketId, channelName, presenceData)
  return NextResponse.json(authResponse)
}
