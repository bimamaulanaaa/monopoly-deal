'use client'

/**
 * The coach that sits over a tutorial game.
 *
 * It never blocks the table: the player makes ordinary moves and the card
 * advances when the engine reports the thing actually happened. That is why it
 * takes the live view rather than a step counter — there is no way to be told
 * "well done" for something you did not do.
 */
import { useEffect, useRef, useState } from 'react'
import type { PlayerView } from '@/game/view'
import { TUTORIAL_STEPS, stepIndexFor } from '@/game/tutorial'
import { play } from '@/lib/sound'

export function TutorialCoach({ view, onFinish }: { view: PlayerView; onFinish: () => void }) {
  const [index, setIndex] = useState(() => stepIndexFor(view))
  const [collapsed, setCollapsed] = useState(false)
  const lastIndex = useRef(index)

  useEffect(() => {
    // Only ever move forward: a step already cleared should not re-open because
    // a later state happens to fail its test.
    const next = stepIndexFor(view, index)
    if (next !== index) setIndex(next)
  }, [view, index])

  useEffect(() => {
    if (index !== lastIndex.current) {
      lastIndex.current = index
      play('notify')
    }
  }, [index])

  const step = TUTORIAL_STEPS[index]
  const last = index === TUTORIAL_STEPS.length - 1
  const progress = `${Math.min(index + 1, TUTORIAL_STEPS.length)} of ${TUTORIAL_STEPS.length}`

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        className="pop-in fixed left-3 top-12 z-50 rounded-full bg-ink px-3 py-1.5 text-[11px] font-extrabold text-paper shadow-lg"
      >
        Coach · {progress}
      </button>
    )
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-10 z-50 flex justify-center px-3">
      <div
        className="pop-in pointer-events-auto w-full max-w-md rounded-2xl p-3 shadow-2xl"
        style={{ background: 'var(--color-ink)', color: 'var(--color-paper)' }}
      >
        <div className="mb-1 flex items-center gap-2">
          <span className="rounded-full bg-[#e8b23a] px-2 py-0.5 text-[10px] font-extrabold text-[#14181f]">
            {progress}
          </span>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="ml-auto rounded-lg px-2 py-0.5 text-[11px] font-bold text-paper/60 active:bg-white/10"
          >
            hide
          </button>
        </div>

        <h2 className="font-display text-[15px] font-extrabold leading-tight">{step.title}</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-paper/80">{step.body}</p>

        {last ? (
          <button
            type="button"
            onClick={onFinish}
            className="mt-2.5 w-full rounded-xl bg-[#e8b23a] py-2.5 text-[13px] font-extrabold text-[#14181f] active:scale-[.98]"
          >
            Got it — play for real
          </button>
        ) : (
          <div className="mt-2 flex items-center gap-1.5">
            {TUTORIAL_STEPS.slice(0, -1).map((_, i) => (
              <span
                key={i}
                className="h-1 flex-1 rounded-full"
                style={{ background: i <= index ? '#e8b23a' : 'rgba(255,253,247,.2)' }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
