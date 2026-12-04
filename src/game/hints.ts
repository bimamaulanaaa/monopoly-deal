/**
 * Drop-target logic for drag and drop.
 *
 * The server holds a GameState; a browser only ever holds a PlayerView. Both
 * need the same answer to "where can this card go?", so the rules live once
 * here over a minimal `ActorContext` and each side supplies a thin adapter.
 * That keeps the two callers from drifting apart.
 *
 * These functions only widen or narrow what the UI offers. The engine still
 * validates the resulting move, so a bug here is a usability problem rather
 * than a rules violation.
 */
import type { CardId, GamePhase, GameState, GroupKey, PendingState, PlayerId } from './types'
import type { PlayerView } from './view'
import { GROUPS, getCard } from './deck'
import { currentPlayerId, getPlayer, isSetComplete } from './state'

/** `board` means "somewhere on my own tableau, work out the group for me". */
export type DropZone = 'bank' | 'board' | 'table' | `group:${GroupKey}`

export const groupZone = (g: GroupKey): DropZone => `group:${g}`

/** The minimum an actor needs to know about themselves to plan a move. */
interface StackLike {
  group: GroupKey
  cards: CardId[]
  house: CardId | null
  hotel: CardId | null
}

interface ActorContext {
  phase: GamePhase
  pending: PendingState | null
  isMyTurn: boolean
  hasDrawn: boolean
  playsRemaining: number
  hand: CardId[]
  board: StackLike[]
}

const fromState = (state: GameState, actor: PlayerId): ActorContext => {
  const me = getPlayer(state, actor)
  return {
    phase: state.phase,
    pending: state.pending,
    isMyTurn: currentPlayerId(state) === actor,
    hasDrawn: state.hasDrawn,
    playsRemaining: state.playsRemaining,
    hand: me.hand,
    board: me.board,
  }
}

const fromView = (view: PlayerView): ActorContext => ({
  phase: view.phase,
  pending: view.pending,
  isMyTurn: view.isYourTurn,
  hasDrawn: view.hasDrawn,
  playsRemaining: view.playsRemaining,
  hand: view.you.hand,
  board: view.you.board,
})

const stackFor = (ctx: ActorContext, group: GroupKey): StackLike | undefined =>
  ctx.board.find((s) => s.group === group)

// ---------------------------------------------------------------------------
// Core rules
// ---------------------------------------------------------------------------

function legalGroups(ctx: ActorContext, card: CardId): GroupKey[] {
  const c = getCard(card)

  if (c.kind === 'property') return [c.group]

  if (c.kind === 'wild') {
    // A multi-colour wild may only join a group already on the board.
    return c.isMultiWild ? c.groups.filter((g) => stackFor(ctx, g)) : [...c.groups]
  }

  if (c.kind === 'action' && (c.action === 'house' || c.action === 'hotel')) {
    return ctx.board
      .filter(
        (s) =>
          isSetComplete(s) &&
          GROUPS[s.group].buildable &&
          (c.action === 'house' ? !s.house : Boolean(s.house) && !s.hotel),
      )
      .map((s) => s.group)
  }

  return []
}

function dropZones(ctx: ActorContext, card: CardId): Set<DropZone> {
  const zones = new Set<DropZone>()

  // Dragging is only ever legal on your own turn, after drawing, with plays left.
  if (ctx.phase !== 'playing') return zones
  if (ctx.pending) return zones
  if (!ctx.isMyTurn) return zones
  if (!ctx.hasDrawn || ctx.playsRemaining < 1) return zones
  if (!ctx.hand.includes(card)) return zones

  const c = getCard(card)

  if (c.bankValue > 0) zones.add('bank')

  const groups = legalGroups(ctx, card)
  for (const g of groups) zones.add(groupZone(g))
  if (groups.length > 0) zones.add('board')

  if (c.kind === 'rent') {
    const chargeable = c.groups.some((g) => {
      const s = stackFor(ctx, g)
      return s && s.cards.length > 0
    })
    if (chargeable) zones.add('table')
  }

  if (c.kind === 'action') {
    switch (c.action) {
      case 'passGo':
      case 'birthday':
      case 'debtCollector':
      case 'slyDeal':
      case 'forcedDeal':
      case 'dealBreaker':
        zones.add('table')
        break
      // Just Say No is a response; Double The Rent rides along with a Rent card.
      // Neither can be dropped on the table on its own.
      default:
        break
    }
  }

  return zones
}

function resolveBoard(
  ctx: ActorContext,
  card: CardId,
): { group: GroupKey } | { ambiguous: GroupKey[] } | null {
  const groups = legalGroups(ctx, card)
  if (groups.length === 0) return null
  if (groups.length === 1) return { group: groups[0] }
  return { ambiguous: groups }
}

// ---------------------------------------------------------------------------
// Server-side adapters (full state)
// ---------------------------------------------------------------------------

export const legalGroupsFor = (state: GameState, actor: PlayerId, card: CardId): GroupKey[] =>
  legalGroups(fromState(state, actor), card)

export const dropZonesFor = (state: GameState, actor: PlayerId, card: CardId): Set<DropZone> =>
  dropZones(fromState(state, actor), card)

export const resolveBoardDrop = (state: GameState, actor: PlayerId, card: CardId) =>
  resolveBoard(fromState(state, actor), card)

// ---------------------------------------------------------------------------
// Client-side adapters (redacted view)
// ---------------------------------------------------------------------------

export const legalGroupsForView = (view: PlayerView, card: CardId): GroupKey[] =>
  legalGroups(fromView(view), card)

export const dropZonesForView = (view: PlayerView, card: CardId): Set<DropZone> =>
  dropZones(fromView(view), card)

export const resolveBoardDropView = (view: PlayerView, card: CardId) =>
  resolveBoard(fromView(view), card)
