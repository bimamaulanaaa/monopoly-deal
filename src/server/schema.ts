/**
 * Request validation.
 *
 * Move payloads arrive from the network and are fed to the rules engine, so
 * they are parsed rather than trusted. The engine is defensive too (it checks
 * ownership and legality), but a malformed shape should be rejected at the
 * edge with a clear 400 instead of relying on that.
 */
import { z } from 'zod'
import { GROUP_KEYS } from '@/game/deck'
import type { Move } from '@/game/moves'

const cardId = z.string().min(1).max(64)
const playerId = z.string().min(1).max(64)
const groupKey = z.enum(GROUP_KEYS as [string, ...string[]])

export const moveSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('draw') }),
  z.object({ type: z.literal('bank'), card: cardId }),
  z.object({ type: z.literal('playProperty'), card: cardId, group: groupKey }),
  z.object({ type: z.literal('moveWild'), card: cardId, toGroup: groupKey }),
  z.object({ type: z.literal('playBuilding'), card: cardId, group: groupKey }),
  z.object({ type: z.literal('passGo'), card: cardId }),
  z.object({ type: z.literal('birthday'), card: cardId }),
  z.object({ type: z.literal('debtCollector'), card: cardId, target: playerId }),
  z.object({
    type: z.literal('rent'),
    card: cardId,
    group: groupKey,
    target: playerId.optional(),
    doubleWith: z.array(cardId).max(2).optional(),
  }),
  z.object({ type: z.literal('slyDeal'), card: cardId, target: playerId, targetCard: cardId }),
  z.object({
    type: z.literal('forcedDeal'),
    card: cardId,
    target: playerId,
    targetCard: cardId,
    ownCard: cardId,
  }),
  z.object({ type: z.literal('dealBreaker'), card: cardId, target: playerId, group: groupKey }),
  z.object({ type: z.literal('endTurn') }),
  // A hand is at most 7 cards, but a Pass Go can briefly push it higher.
  z.object({ type: z.literal('discard'), cards: z.array(cardId).min(1).max(20) }),
  z.object({ type: z.literal('pay'), cards: z.array(cardId).max(60) }),
  z.object({ type: z.literal('justSayNo'), card: cardId.nullable() }),
])

export const moveRequestSchema = z.object({
  clientMoveId: z.string().min(1).max(80),
  move: moveSchema,
})

export const nameSchema = z.object({
  name: z.string().max(40).optional(),
})

export const joinSchema = z.object({
  name: z.string().max(40).optional(),
})

/** Parsed moves are structurally valid; the engine still rules on legality. */
export type ParsedMove = Move

/** Something a player wants to say, react with, or throw. */
export const sayRequestSchema = z.object({
  kind: z.enum(['say', 'emote', 'throw']),
  body: z.string().min(1).max(200),
  target: playerId.optional(),
})
