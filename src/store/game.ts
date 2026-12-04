'use client'

/**
 * Local game store: the real engine running in the browser, no server and no
 * accounts.
 *
 * Two modes share it.
 *
 *  - PASS AND PLAY: humans share one device, so the view belongs to whoever
 *    must act next and a handoff screen hides it between turns.
 *  - SOLO vs BOTS: the view always belongs to YOU. Bots take their turns on a
 *    timer, deciding from their own redacted view — they cannot see your hand.
 *
 * It exposes a redacted PlayerView rather than the GameState, the same shape
 * the server sends over the wire, so the UI has exactly one data contract and
 * local play exercises the real redaction path.
 */
import { create } from 'zustand'
import type { GameState, PlayerId } from '@/game/types'
import type { Move } from '@/game/moves'
import { createGame } from '@/game/state'
import { applyMove } from '@/game/engine'
import { type PlayerView, redact } from '@/game/view'
import { type BotSkill, botMove } from '@/game/bot'
import { createTutorialGame } from '@/game/tutorial'
import { play, soundForMove } from '@/lib/sound'

/** How long a bot pauses before acting, so its turn can be followed. */
const BOT_THINK_MS = 850

export interface GameStore {
  state: GameState | null
  /** The view for whoever the screen currently belongs to. */
  view: PlayerView | null
  /** Whoever must act next — a bot, or the human at this device. */
  actor: PlayerId | null
  /** Set in solo mode: the seat this device always looks through. */
  humanId: PlayerId | null
  botIds: PlayerId[]
  /** True while a bot is thinking, so the UI can say so. */
  botThinking: boolean
  seed: string
  error: string | null
  startPassAndPlay: (names: string[]) => void
  startSolo: (yourName: string, botCount: number, skill: BotSkill) => void
  /** A guided first game against one easy bot, with a stacked opening hand. */
  startTutorial: (yourName: string) => void
  /** True while the coach is running. */
  tutorial: boolean
  endTutorial: () => void
  submit: (move: Move) => boolean
  clearError: () => void
  reset: () => void
}

/**
 * Whoever must act next. A player owing a response takes precedence over the
 * player whose turn it is, because the table is blocked until they answer.
 */
export function nextActor(state: GameState | null): PlayerId | null {
  if (!state || state.phase !== 'playing') return null
  const p = state.pending
  if (p) {
    if (p.type === 'discard') return p.player
    if (p.type === 'justSayNo') return p.respondent
    const open = p.debts.find((d) => !d.settled)
    if (open) {
      // The creditor acts only while answering a refusal.
      return open.jsnChain.length % 2 === 1 ? open.creditor : open.debtor
    }
  }
  return state.order[state.turnIndex] ?? null
}

/**
 * At the end of a game there is no actor, but the winner screen still needs a
 * view. Fall back to the first seat so the table can render its result.
 */
function viewerFor(state: GameState, humanId: PlayerId | null): PlayerId {
  if (humanId) return humanId
  return nextActor(state) ?? state.order[0]
}

let botTimer: ReturnType<typeof setTimeout> | null = null
const clearBotTimer = () => {
  if (botTimer) clearTimeout(botTimer)
  botTimer = null
}

export const useGame = create<GameStore>((set, get) => {
  /** Rebuild the exposed view and hand over to a bot if it is their move. */
  function settle(state: GameState, skill: BotSkill = 'normal') {
    const { humanId, botIds, seed } = get()
    const actor = nextActor(state)
    set({
      state,
      error: null,
      actor,
      view: redact(state, viewerFor(state, humanId), { seedReveal: seed }),
      botThinking: Boolean(actor && botIds.includes(actor)),
    })

    clearBotTimer()
    if (!actor || !botIds.includes(actor) || state.phase !== 'playing') {
      set({ botThinking: false })
      return
    }

    botTimer = setTimeout(() => {
      const current = get().state
      if (!current || current.phase !== 'playing') return
      const who = nextActor(current)
      if (!who || !get().botIds.includes(who)) return

      // The bot decides from ITS OWN redacted view — never the full state.
      const move = botMove(redact(current, who), skill) ?? { type: 'endTurn' as const }
      const result = applyMove(current, { playerId: who, clientMoveId: `${who}-${current.version}`, move })
      if (!result.ok) {
        // A bot should never propose an illegal move; if it does, do not wedge
        // the game — end its turn and carry on.
        const bail = applyMove(current, {
          playerId: who,
          clientMoveId: `${who}-bail-${current.version}`,
          move: { type: 'endTurn' },
        })
        settle(bail.ok ? bail.state : current, skill)
        return
      }
      play(soundForMove(move.type))
      settle(result.state, skill)
    }, BOT_THINK_MS)
  }

  return {
    state: null,
    view: null,
    actor: null,
    humanId: null,
    botIds: [],
    botThinking: false,
    tutorial: false,
    seed: '',
    error: null,

    startPassAndPlay: (names) => {
      clearBotTimer()
      const seed = globalThis.crypto?.randomUUID?.() ?? `seed-${Date.now()}`
      const players = names.map((name, i) => ({
        id: `p${i + 1}`,
        name: name.trim() || `Player ${i + 1}`,
      }))
      const state = createGame(players, seed)
      set({ seed, humanId: null, botIds: [], tutorial: false })
      settle(state)
    },

    startSolo: (yourName, botCount, skill) => {
      clearBotTimer()
      const seed = globalThis.crypto?.randomUUID?.() ?? `seed-${Date.now()}`
      const names = ['Ace', 'Birdie', 'Cass', 'Dex']
      const players = [
        { id: 'p1', name: yourName.trim() || 'You' },
        ...Array.from({ length: botCount }, (_, i) => ({
          id: `p${i + 2}`,
          name: names[i] ?? `Bot ${i + 1}`,
        })),
      ]
      const state = createGame(players, seed)
      set({ seed, humanId: 'p1', botIds: players.slice(1).map((p) => p.id), tutorial: false })
      settle(state, skill)
    },

    startTutorial: (yourName) => {
      clearBotTimer()
      const state = createTutorialGame(yourName)
      set({ seed: '', humanId: 'p1', botIds: ['p2'], tutorial: true })
      // An easy bot: the point is to learn the moves, not to be beaten.
      settle(state, 'easy')
    },

    endTutorial: () => set({ tutorial: false }),

    submit: (move) => {
      const { state, actor, humanId, botIds } = get()
      if (!state || !actor) return false
      // In solo mode only the human submits through the UI.
      if (humanId && botIds.includes(actor)) return false

      const result = applyMove(state, {
        playerId: actor,
        clientMoveId: `${actor}-${state.version}`,
        move,
      })
      if (!result.ok) {
        set({ error: result.error.message })
        return false
      }
      settle(result.state)
      return true
    },

    clearError: () => set({ error: null }),
    reset: () => {
      clearBotTimer()
      set({
        state: null,
        view: null,
        seed: '',
        error: null,
        actor: null,
        humanId: null,
        botIds: [],
        botThinking: false,
        tutorial: false,
      })
    },
  }
})

// Dev-only debugging handle so the running game can be inspected from the
// browser console. Never exposed in a production build.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  ;(window as unknown as { __game: unknown }).__game = useGame
}
