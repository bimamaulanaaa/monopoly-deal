/**
 * What the floating chat feed should be showing, right now.
 *
 * Kept out of the component because the interesting part is a decision, not a
 * render: which messages count as new talk, and when they go quiet again.
 */
import type { ChatMessage } from '@/server/room'

/** How long a bubble stays on the cloth. */
export const FEED_HOLD_MS = 7000
/** At most this many at once, so chat never buries the table. */
export const FEED_MAX = 3

/**
 * The backlog already in the room when a table opens.
 *
 * Marked infinitely old rather than "now minus a bit": joining a game
 * mid-conversation should not replay it, and a sentinel cannot be defeated by
 * an unusual clock.
 */
export function seedFeed(messages: ChatMessage[]): Map<string, number> {
  return new Map(messages.map((m) => [m.id, Number.NEGATIVE_INFINITY]))
}

/**
 * The messages to show at `now`.
 *
 * Age is measured from when THIS client first saw a message, never from the
 * server's timestamp on it, because those are two different clocks: a phone a
 * few minutes out would otherwise show every message forever or none at all.
 *
 * `firstSeen` is the caller's memory between calls and is updated in place.
 */
export function liveFeed(
  messages: ChatMessage[],
  firstSeen: Map<string, number>,
  now: number,
  hold: number = FEED_HOLD_MS,
): ChatMessage[] {
  const live: ChatMessage[] = []

  for (const m of messages) {
    let at = firstSeen.get(m.id)
    if (at === undefined) {
      at = now
      firstSeen.set(m.id, at)
    }
    if (now - at < hold) live.push(m)
  }

  // Ids that have fallen off the room's history will never come back, so the
  // map must not grow for the length of a long game.
  if (firstSeen.size > messages.length) {
    const present = new Set(messages.map((m) => m.id))
    for (const id of firstSeen.keys()) if (!present.has(id)) firstSeen.delete(id)
  }

  return live.slice(-FEED_MAX)
}
