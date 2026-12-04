'use client'

/**
 * Table talk: chat, reactions, and throwing things at each other.
 *
 * None of it touches the game. The server keeps these messages in a list the
 * rules engine never reads, so nothing said or thrown here can change what is
 * on the table — which is what makes it safe to let people spam it.
 *
 * Messages arrive on the same poll as everything else, so chat costs no extra
 * network traffic.
 */
import { useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '@/server/room'
import { EMOTES, THROWABLES } from '@/server/room'
import { type PlayerView, nameInView } from '@/game/view'
import { FEED_HOLD_MS, liveFeed, seedFeed } from '@/lib/feed'
import { play } from '@/lib/sound'
import { BigButton, Sheet } from './Sheet'

type Send = (kind: 'say' | 'emote' | 'throw', body: string, target?: string) => Promise<void>

// ---------------------------------------------------------------------------
// The sheet
// ---------------------------------------------------------------------------

export function TableTalk({
  view,
  messages,
  onSend,
  onClose,
}: {
  view: PlayerView
  messages: ChatMessage[]
  onSend: Send
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [aiming, setAiming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])

  const send = async (kind: 'say' | 'emote' | 'throw', body: string, target?: string) => {
    setBusy(true)
    await onSend(kind, body, target)
    setBusy(false)
  }

  const rivals = view.opponents.filter((o) => !o.forfeited)

  return (
    <Sheet title="Table talk" subtitle="Nothing here affects the game." onClose={onClose}>
      {/* History */}
      <div className="mb-3 max-h-48 space-y-1 overflow-y-auto rounded-xl bg-white/5 p-2">
        {messages.length === 0 && (
          <p className="py-4 text-center text-[12px] text-white/45">Nobody has said anything yet.</p>
        )}
        {messages.map((m) => (
          <p key={m.id} className="text-[12.5px] leading-snug">
            <span className="font-bold text-[#e8b23a]">{nameInView(view, m.from)}</span>{' '}
            {m.kind === 'say' && <span className="text-white/85">{m.body}</span>}
            {m.kind === 'emote' && <span className="text-[15px]">{m.body}</span>}
            {m.kind === 'throw' && (
              <span className="text-white/70">
                threw {m.body} at{' '}
                <span className="font-bold text-white/90">{nameInView(view, m.target ?? null)}</span>
              </span>
            )}
          </p>
        ))}
        <div ref={endRef} />
      </div>

      {/* Say something */}
      <div className="mb-3 flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && text.trim() && !busy) {
              void send('say', text).then(() => setText(''))
            }
          }}
          maxLength={140}
          placeholder="Say something"
          className="min-w-0 flex-1 rounded-xl bg-white/12 px-3 py-2.5 text-[13px] font-medium text-white outline-none placeholder:text-white/40 focus:bg-white/18"
        />
        <button
          type="button"
          disabled={busy || !text.trim()}
          onClick={() => void send('say', text).then(() => setText(''))}
          className="shrink-0 rounded-xl bg-[#e8b23a] px-4 text-[13px] font-extrabold text-[#14181f] disabled:opacity-35"
        >
          Send
        </button>
      </div>

      {/* Reactions */}
      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-white/45">React</p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {EMOTES.map((e) => (
          <button
            key={e}
            type="button"
            disabled={busy}
            onClick={() => void send('emote', e)}
            className="rounded-xl bg-white/10 px-3 py-2 text-[18px] active:bg-white/20 disabled:opacity-40"
          >
            {e}
          </button>
        ))}
      </div>

      {/* Throw something */}
      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
        {aiming ? `Throw ${aiming} at…` : 'Throw something'}
      </p>
      {aiming === null ? (
        <div className="flex flex-wrap gap-1.5">
          {THROWABLES.map((e) => (
            <button
              key={e}
              type="button"
              disabled={rivals.length === 0}
              onClick={() => setAiming(e)}
              className="rounded-xl bg-white/10 px-3 py-2 text-[18px] active:bg-white/20 disabled:opacity-35"
            >
              {e}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-1.5">
          {rivals.map((o) => (
            <button
              key={o.id}
              type="button"
              disabled={busy}
              onClick={() => {
                void send('throw', aiming, o.id)
                setAiming(null)
              }}
              className="flex w-full items-center gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-left text-[13px] font-bold active:bg-white/20"
            >
              <span className="text-[16px]">{aiming}</span>
              <span>{o.name}</span>
            </button>
          ))}
          <BigButton tone="plain" onClick={() => setAiming(null)}>
            Never mind
          </BigButton>
        </div>
      )}
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// The flying emoji
// ---------------------------------------------------------------------------

interface Flight {
  key: string
  emoji: string
  dx: number
  dy: number
}

/**
 * Animates throws as they arrive.
 *
 * Only messages newer than the ones already seen are animated, so a poll that
 * re-delivers the same history does not replay the whole fight.
 */
export function ThrowOverlay({
  view,
  messages,
  onHit,
}: {
  view: PlayerView
  messages: ChatMessage[]
  onHit?: (target: string) => void
}) {
  const seen = useRef<Set<string> | null>(null)
  const [flights, setFlights] = useState<Flight[]>([])

  useEffect(() => {
    const ids = new Set(messages.map((m) => m.id))
    if (seen.current === null) {
      // Do not replay history on first load.
      seen.current = ids
      return
    }

    const fresh = messages.filter((m) => m.kind === 'throw' && !seen.current!.has(m.id))
    seen.current = ids
    if (fresh.length === 0) return

    const added = fresh.map((m) => {
      // Aim roughly at where that seat sits: rivals are listed across the top,
      // so spread the landing point by their index.
      const i = view.opponents.findIndex((o) => o.id === m.target)
      const spread = view.opponents.length > 1 ? (i / (view.opponents.length - 1) - 0.5) * 220 : 0
      const mine = m.target === view.you.id
      return {
        key: m.id,
        emoji: m.body,
        dx: mine ? 0 : spread,
        // At you lands low; at a rival lands high, where their seat is.
        dy: mine ? 120 : -260,
      }
    })

    setFlights((f) => [...f, ...added])
    play('notify')
    for (const m of fresh) if (m.target) onHit?.(m.target)

    const t = setTimeout(() => {
      setFlights((f) => f.filter((x) => !added.some((a) => a.key === x.key)))
    }, 1200)
    return () => clearTimeout(t)
  }, [messages, view.opponents, view.you.id, onHit])

  if (flights.length === 0) return null

  return (
    <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
      {flights.map((f) => (
        <span
          key={f.key}
          className="lob absolute text-[42px]"
          style={
            {
              left: '50%',
              bottom: '22%',
              '--lob-x': `${f.dx}px`,
              '--lob-y': `${f.dy}px`,
            } as React.CSSProperties
          }
        >
          {f.emoji}
        </span>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// On the table: the feed and the send bar
// ---------------------------------------------------------------------------

/**
 * Recent talk, floating over the cloth.
 *
 * Chat used to live behind a button, which meant nobody saw it until they went
 * looking. Messages now surface where the game is and fade on their own, so the
 * table stays readable.
 */
export function ChatFeed({ view, messages }: { view: PlayerView; messages: ChatMessage[] }) {
  const [shown, setShown] = useState<ChatMessage[]>([])
  const firstSeen = useRef<Map<string, number> | null>(null)

  useEffect(() => {
    // Whatever was already in the room when this table opened is backlog.
    if (firstSeen.current === null) firstSeen.current = seedFeed(messages)
    const seen = firstSeen.current

    /*
     * Re-evaluate now, then wake exactly when the oldest bubble is due to go.
     *
     * The first version set one timeout per arriving batch, which React then
     * cancelled on the next poll's re-render — so on a table where anything
     * else was happening, bubbles went up and never came down. Recomputing
     * from scratch makes a cancelled timer harmless: the effect re-runs and
     * immediately re-establishes the schedule.
     */
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const now = Date.now()
      const next = liveFeed(messages, seen, now)
      setShown((cur) =>
        cur.length === next.length && cur.every((m, i) => m.id === next[i].id) ? cur : next,
      )
      if (next.length === 0) return
      const oldest = Math.min(...next.map((m) => seen.get(m.id) ?? now))
      timer = setTimeout(tick, Math.max(50, oldest + FEED_HOLD_MS - now))
    }
    tick()

    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [messages])

  if (shown.length === 0) return null

  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-1 z-30 flex flex-col gap-1">
      {shown.map((m) => (
        <div
          key={m.id}
          className="pop-in max-w-[85%] self-start rounded-2xl px-2.5 py-1.5 text-[12px] leading-snug shadow-lg"
          style={{ background: 'rgba(26,29,35,.92)', color: 'var(--color-paper)' }}
        >
          <span className="font-bold text-[#e8b23a]">{nameInView(view, m.from)}</span>{' '}
          {m.kind === 'say' && <span>{m.body}</span>}
          {m.kind === 'emote' && <span className="text-[15px]">{m.body}</span>}
          {m.kind === 'throw' && (
            <span className="text-paper/80">
              threw {m.body} at {nameInView(view, m.target ?? null)}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

/** The four reactions offered without opening anything. */
const QUICK = ['😀', '😭', '👏', '💸'] as const

/**
 * An always-visible send bar.
 *
 * Reactions are one tap. Throwing arms an aim mode and the player taps the seat
 * they want to hit, which reads more like throwing than picking a name off a
 * list does.
 */
export function ChatBar({
  onSend,
  aiming,
  onAim,
  onOpenHistory,
}: {
  onSend: Send
  aiming: string | null
  onAim: (emoji: string | null) => void
  onOpenHistory: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [trayOpen, setTrayOpen] = useState(false)

  const send = async (kind: 'say' | 'emote', body: string) => {
    setBusy(true)
    await onSend(kind, body)
    setBusy(false)
  }

  return (
    <div className="relative">
      {aiming && (
        <div className="pop-in mb-1 rounded-xl bg-boxred px-3 py-1.5 text-center text-[11px] font-extrabold text-paper">
          Tap a player to throw {aiming} · <button type="button" onClick={() => onAim(null)}>cancel</button>
        </div>
      )}

      {trayOpen && (
        <div className="pop-in mb-1 flex flex-wrap gap-1 rounded-xl bg-black/35 p-1.5">
          {EMOTES.map((e) => (
            <button
              key={e}
              type="button"
              disabled={busy}
              onClick={() => {
                void send('emote', e)
                setTrayOpen(false)
              }}
              className="rounded-lg px-2 py-1 text-[17px] active:bg-white/15"
            >
              {e}
            </button>
          ))}
          {THROWABLES.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                onAim(e)
                setTrayOpen(false)
              }}
              className="rounded-lg px-2 py-1 text-[17px] opacity-80 ring-1 ring-inset ring-white/25 active:bg-white/15"
              title={`Throw ${e}`}
            >
              {e}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1">
        {QUICK.map((e) => (
          <button
            key={e}
            type="button"
            disabled={busy}
            onClick={() => void send('emote', e)}
            className="shrink-0 rounded-lg bg-black/30 px-2 py-1.5 text-[15px] active:bg-black/50 disabled:opacity-40"
          >
            {e}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setTrayOpen((v) => !v)}
          aria-label="More reactions and things to throw"
          className="shrink-0 rounded-lg bg-black/30 px-2 py-1.5 text-[13px] font-bold text-paper/80 active:bg-black/50"
        >
          {trayOpen ? '×' : '＋'}
        </button>

        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && text.trim() && !busy) {
              void send('say', text).then(() => setText(''))
            }
          }}
          maxLength={140}
          placeholder="Say something…"
          className="min-w-0 flex-1 rounded-lg bg-black/30 px-2.5 py-1.5 text-[12px] font-medium text-paper outline-none placeholder:text-paper/40 focus:bg-black/45"
        />
        {text.trim() ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send('say', text).then(() => setText(''))}
            className="shrink-0 rounded-lg bg-[#e8b23a] px-2.5 py-1.5 text-[12px] font-extrabold text-[#14181f] disabled:opacity-40"
          >
            Send
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenHistory}
            aria-label="Full chat history"
            className="shrink-0 rounded-lg bg-black/30 px-2 py-1.5 text-[11px] font-bold text-paper/70 active:bg-black/50"
          >
            all
          </button>
        )}
      </div>
    </div>
  )
}
