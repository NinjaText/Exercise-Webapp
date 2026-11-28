export function threadChannel(userId1: string, userId2: string): string {
  return `private-thread-${[userId1, userId2].sort().join('-')}`
}

/**
 * Message payloads for one user's inbox. Private: only that user can
 * subscribe (app/api/pusher/auth), so nobody else sees their new messages.
 */
export function inboxChannel(userId: string): string {
  return `private-inbox-${userId}`
}

/**
 * Online status only — never carries message data. A user joins their own
 * channel to appear online; their contacts subscribe to it for the dot.
 */
export function presenceChannel(userId: string): string {
  return `presence-inbox-${userId}`
}
