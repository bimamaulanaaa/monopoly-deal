'use client'

/**
 * The end of a game.
 *
 * The old version said only "Ana wins" and left it there, which threw away the
 * most interesting thing that just happened: what she actually built. This lays
 * out the winning sets as real cards, dealt in one after another, then the rest
 * of the table underneath so everyone can see how close it was.
 */
import { useEffect, useState } from 'react'
import { GROUPS, SETS_TO_WIN } from '@/game/deck'
import { GROUP_THEME, readableOn } from '@/game/theme'
import { type PlayerView, seatById, seatsOf } from '@/game/view'
import { CardFace } from './CardFace'
import { BigButton } from './Sheet'

export function WinScreen({ view, onNewGame }: { view: PlayerView; onNewGame?: () => void }) {
  const winner = view.winner ? seatById(view, view.winner) : null
  const iWon = view.winner === view.you.id
  const sets = winner?.board.filter((b) => b.complete) ?? []
  const others = seatsOf(view).filter((p) => p.id !== view.winner)

  // Reveal the sets one at a time so the win lands as a sequence, not a dump.
  const [revealed, setRevealed] = useState(0)
  useEffect(() => {
    if (revealed >= sets.length) return
    const t = setTimeout(() => setRevealed((n) => n + 1), revealed === 0 ? 350 : 620)
    return () => clearTimeout(t)
  }, [revealed, sets.length])

  return (
    <main className="flex min-h-dvh flex-col items-center gap-4 overflow-y-auto p-5 text-paper">
      <header className="pt-6 text-center">
        <div className="text-5xl">{iWon ? '🏆' : '🎲'}</div>
        <h1 className="mt-2 font-display text-2xl font-extrabold">
          {winner ? `${winner.name} wins` : 'Game over'}
        </h1>
        <p className="mt-1 text-sm text-paper/65">
          {iWon ? 'You got there first.' : `${SETS_TO_WIN} complete sets on the table.`}
        </p>
      </header>

      {/* The winning tableau, dealt out in order. */}
      <section className="w-full max-w-md space-y-2">
        {sets.map((stack, i) => {
          const t = GROUP_THEME[stack.group]
          if (i >= revealed) {
            // Hold the row's space so nothing jumps as each set arrives.
            return <div key={stack.group} className="h-[104px]" aria-hidden="true" />
          }
          return (
            <div
              key={stack.group}
              className="trophy-in rounded-xl p-2"
              style={{ background: 'rgba(255,253,247,.10)', boxShadow: '0 2px 10px rgba(0,0,0,.3)' }}
            >
              <div className="mb-1.5 flex items-center gap-2">
                <span
                  className="rounded px-1.5 py-0.5 text-[11px] font-extrabold"
                  style={{ background: t.hex, color: readableOn(t.hex) }}
                >
                  {t.glyph} {t.label}
                </span>
                <span className="numeral text-[11px] font-bold text-paper/60">
                  {stack.cards.length}/{GROUPS[stack.group].setSize}
                  {stack.house && ' + house'}
                  {stack.hotel && ' + hotel'}
                </span>
                <span className="numeral ml-auto text-[11px] font-extrabold text-[#e8b23a]">
                  rent ${stack.rent}M
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {stack.cards.map((id, j) => (
                  <CardFace key={id} card={id} size="sm" enter={{ how: 'land', delay: j * 70 }} />
                ))}
                {stack.house && <CardFace card={stack.house} size="sm" />}
                {stack.hotel && <CardFace card={stack.hotel} size="sm" />}
              </div>
            </div>
          )
        })}
      </section>

      {/* Everyone else, so the result has context. */}
      {revealed >= sets.length && others.length > 0 && (
        <section className="pop-in w-full max-w-md">
          <h2 className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-paper/45">
            Final table
          </h2>
          <ul className="space-y-1">
            {winner && (
              <li className="flex items-center gap-2 rounded-lg bg-[#e8b23a]/15 px-3 py-2 text-[13px]">
                <span className="font-bold">{winner.name}</span>
                <span className="numeral ml-auto text-paper/70">
                  {winner.completedSets} sets · ${winner.bankTotal}M
                </span>
              </li>
            )}
            {others.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-[13px]"
              >
                <span className="font-bold text-paper/85">{p.name}</span>
                <span className="numeral ml-auto text-paper/60">
                  {p.completedSets} set{p.completedSets === 1 ? '' : 's'} · ${p.bankTotal}M
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.seedReveal && revealed >= sets.length && (
        <p className="pop-in max-w-md text-center text-[11px] leading-relaxed text-paper/45">
          Shuffle seed{' '}
          <code className="break-all rounded bg-black/30 px-1">{view.seedReveal}</code> — replaying it
          reproduces this exact deal, so the deck can be checked.
        </p>
      )}

      <div className="mt-auto w-full max-w-xs pb-4 pt-2">
        {onNewGame && <BigButton onClick={onNewGame}>New game</BigButton>}
      </div>
    </main>
  )
}
