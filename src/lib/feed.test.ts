import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/server/room'
import { FEED_HOLD_MS, FEED_MAX, liveFeed, seedFeed } from './feed'

const msg = (id: string, body = id): ChatMessage => ({
  id,
  from: 'p2',
  kind: 'say',
  body,
  at: 0,
})

describe('liveFeed', () => {
  it('shows the first message of a conversation', () => {
    // The regression this file exists for: the old feed seeded its memory in
    // an effect, so the opening message of a game was filed as backlog and
    // never appeared — every message after it did, which made it look fine.
    const seen = seedFeed([])
    expect(liveFeed([msg('a')], seen, 1_000)).toHaveLength(1)
  })

  it('stays quiet when a table opens mid-conversation', () => {
    const history = [msg('a'), msg('b'), msg('c')]
    const seen = seedFeed(history)
    expect(liveFeed(history, seen, 1_000)).toEqual([])
  })

  it('still shows the next message after a quiet open', () => {
    const history = [msg('a')]
    const seen = seedFeed(history)
    liveFeed(history, seen, 1_000)
    const shown = liveFeed([...history, msg('b')], seen, 1_200)
    expect(shown.map((m) => m.id)).toEqual(['b'])
  })

  it('drops a message once it has had its time', () => {
    const seen = seedFeed([])
    const all = [msg('a')]
    expect(liveFeed(all, seen, 1_000)).toHaveLength(1)
    expect(liveFeed(all, seen, 1_000 + FEED_HOLD_MS - 1)).toHaveLength(1)
    expect(liveFeed(all, seen, 1_000 + FEED_HOLD_MS)).toEqual([])
  })

  it('ages a message from when this client saw it, not the stated time', () => {
    // Server clock and phone clock are not the same clock. A message stamped
    // an hour in the past must still be shown when it has only just arrived.
    const seen = seedFeed([])
    const stale: ChatMessage = { ...msg('a'), at: 1 }
    expect(liveFeed([stale], seen, 3_600_000)).toHaveLength(1)
  })

  it('never shows more than a few at once', () => {
    const seen = seedFeed([])
    const burst = Array.from({ length: 10 }, (_, i) => msg(`m${i}`))
    const shown = liveFeed(burst, seen, 1_000)
    expect(shown).toHaveLength(FEED_MAX)
    // The newest ones, and in order.
    expect(shown.map((m) => m.id)).toEqual(['m7', 'm8', 'm9'])
  })

  it('does not replay a message because the poll handed back a new array', () => {
    const seen = seedFeed([])
    liveFeed([msg('a')], seen, 1_000)
    // Same message, fresh objects, as a refetch would produce.
    const shown = liveFeed([msg('a')], seen, 1_000 + FEED_HOLD_MS)
    expect(shown).toEqual([])
  })

  it('forgets messages that have fallen off the room history', () => {
    const seen = seedFeed([])
    liveFeed([msg('a'), msg('b')], seen, 1_000)
    liveFeed([msg('b'), msg('c')], seen, 1_100)
    expect([...seen.keys()]).toEqual(['b', 'c'])
  })
})
