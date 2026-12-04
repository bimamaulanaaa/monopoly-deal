'use client'

/**
 * Everything the table can be waiting on: settle a debt, refuse an action,
 * or discard down to the hand limit.
 *
 * Driven entirely by the redacted PlayerView, so it works identically for
 * local pass-and-play and for online play.
 */
import { useState } from 'react'
import type { CardId } from '@/game/types'
import type { Move } from '@/game/moves'
import { HAND_LIMIT, getCard } from '@/game/deck'
import { GROUP_THEME } from '@/game/theme'
import { type PlayerView, nameInView, payableCardsInView } from '@/game/view'
import { CardFace, cardLabel as label } from './CardFace'
import { BigButton, Sheet } from './Sheet'

const jsnInHand = (view: PlayerView): CardId | null =>
  view.you.hand.find((c) => {
    const card = getCard(c)
    return card.kind === 'action' && card.action === 'justSayNo'
  }) ?? null

export function PendingPanel({
  view,
  submit,
}: {
  view: PlayerView
  submit: (move: Move) => boolean | void | Promise<void>
}) {
  const pending = view.pending
  const [selected, setSelected] = useState<CardId[]>([])
  const [discarding, setDiscarding] = useState<CardId[]>([])

  if (!pending) return null
  const meId = view.you.id

  // ---- discard -----------------------------------------------------------
  if (pending.type === 'discard') {
    if (pending.player !== meId) return null
    const need = pending.count
    return (
      <Sheet
        title={`Discard ${need} card${need === 1 ? '' : 's'}`}
        subtitle={`Hand limit is ${HAND_LIMIT}. Pick ${need} to let go.`}
        footer={
          <BigButton
            disabled={discarding.length !== need}
            onClick={() => {
              submit({ type: 'discard', cards: discarding })
              setDiscarding([])
            }}
          >
            {discarding.length === need ? `Discard ${need}` : `Selected ${discarding.length} of ${need}`}
          </BigButton>
        }
      >
        <div className="flex flex-wrap gap-2">
          {view.you.hand.map((c) => (
            <CardFace
              key={c}
              card={c}
              size="md"
              selected={discarding.includes(c)}
              onClick={() =>
                setDiscarding((prev) =>
                  prev.includes(c) ? prev.filter((x) => x !== c) : prev.length < need ? [...prev, c] : prev,
                )
              }
            />
          ))}
        </div>
      </Sheet>
    )
  }

  // ---- just say no over a property action ---------------------------------
  if (pending.type === 'justSayNo') {
    if (pending.respondent !== meId) return null
    const card = jsnInHand(view)
    const effect = pending.effect
    const refusing = pending.chain.length % 2 === 1

    // Who is doing this to you, and to exactly which card. Without this the
    // sheet only said "someone is trying to take one of your properties",
    // which is not enough to decide whether to spend a Just Say No.
    const attacker = nameInView(
      view,
      effect.kind === 'swapProperty' ? effect.a : effect.to,
    )
    const what =
      effect.kind === 'stealSet'
        ? `take your complete ${GROUP_THEME[effect.group].label} set`
        : effect.kind === 'stealProperty'
          ? 'take this property from you'
          : effect.kind === 'swapProperty'
            ? 'swap this property with you'
            : `charge you $${effect.amount}M`

    return (
      <Sheet
        title={refusing ? `${attacker} said no` : `${attacker} played ${label(effect.sourceCard)}`}
        subtitle={
          refusing
            ? 'Your action was refused. Counter with your own Just Say No, or let it go.'
            : `${attacker} wants to ${what}.`
        }
      >
        <div className="space-y-3">
          {/* Show the actual cards involved, not just a description. */}
          {!refusing && effect.kind === 'stealProperty' && (
            <div className="flex items-center justify-center gap-3 rounded-xl bg-white/5 py-3">
              <CardFace card={effect.card} size="md" />
              <span className="text-2xl text-white/40">→</span>
              <span className="text-xs font-bold text-white/70">{attacker}</span>
            </div>
          )}
          {!refusing && effect.kind === 'swapProperty' && (
            <div className="flex items-center justify-center gap-2 rounded-xl bg-white/5 py-3">
              <div className="text-center">
                <CardFace card={effect.take} size="md" />
                <p className="mt-1 text-[10px] font-bold text-white/60">you lose</p>
              </div>
              <span className="text-xl text-white/40">⇄</span>
              <div className="text-center">
                <CardFace card={effect.give} size="md" />
                <p className="mt-1 text-[10px] font-bold text-white/60">you get</p>
              </div>
            </div>
          )}
          {!refusing && effect.kind === 'stealSet' && (
            <div className="rounded-xl bg-white/5 p-3 text-center">
              <span
                className="inline-block rounded px-2 py-1 text-xs font-extrabold text-white"
                style={{ background: GROUP_THEME[effect.group].hex }}
              >
                {GROUP_THEME[effect.group].glyph} {GROUP_THEME[effect.group].label}
              </span>
              <p className="mt-2 text-[11px] text-white/60">
                Your whole completed set, buildings included.
              </p>
            </div>
          )}

          <BigButton disabled={!card} onClick={() => card && submit({ type: 'justSayNo', card })}>
            {card ? 'Play Just Say No' : 'No Just Say No in hand'}
          </BigButton>
          <BigButton tone="plain" onClick={() => submit({ type: 'justSayNo', card: null })}>
            {refusing ? 'Let it go' : 'Allow it'}
          </BigButton>
        </div>
      </Sheet>
    )
  }

  // ---- payment -----------------------------------------------------------
  const debt = pending.debts.find((d) => !d.settled && d.debtor === meId)
  const counter = pending.debts.find(
    (d) => !d.settled && d.creditor === meId && d.jsnChain.length % 2 === 1,
  )

  if (counter) {
    const card = jsnInHand(view)
    return (
      <Sheet
        title="They refused to pay"
        subtitle={`${nameInView(view, counter.debtor)} played Just Say No on your $${counter.amount}M charge.`}
      >
        <div className="space-y-2">
          <BigButton disabled={!card} onClick={() => card && submit({ type: 'justSayNo', card })}>
            {card ? 'Counter with Just Say No' : 'No Just Say No in hand'}
          </BigButton>
          <BigButton tone="plain" onClick={() => submit({ type: 'justSayNo', card: null })}>
            Let it go
          </BigButton>
        </div>
      </Sheet>
    )
  }

  if (!debt) return null

  const options = payableCardsInView(view.you)
  const total = selected.reduce((sum, id) => sum + getCard(id).bankValue, 0)
  const everything = options.reduce((sum, id) => sum + getCard(id).bankValue, 0)
  const mustGiveAll = everything <= debt.amount
  const enough = total >= debt.amount || (mustGiveAll && selected.length === options.length)
  const refuseCard = jsnInHand(view)

  return (
    <Sheet
      title={`You owe ${nameInView(view, debt.creditor)} $${debt.amount}M`}
      subtitle={
        mustGiveAll
          ? `From ${label(pending.sourceCard)}. You only have $${everything}M — hand over everything and the debt is cleared.`
          : `From ${label(pending.sourceCard)}. Pick cards from your bank or board. Selected $${total}M.`
      }
      footer={
        <div className="space-y-2">
          <BigButton
            disabled={!enough}
            onClick={() => {
              submit({ type: 'pay', cards: selected })
              setSelected([])
            }}
          >
            {enough ? `Pay $${total}M` : `Need $${debt.amount - total}M more`}
          </BigButton>
          {mustGiveAll && options.length > 0 && (
            <BigButton tone="plain" onClick={() => setSelected(options)}>
              Select everything
            </BigButton>
          )}
          {refuseCard && (
            <BigButton tone="danger" onClick={() => submit({ type: 'justSayNo', card: refuseCard })}>
              Just Say No instead
            </BigButton>
          )}
        </div>
      }
    >
      {options.length === 0 ? (
        <p className="py-6 text-center text-sm text-white/60">You have nothing to pay with.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {options.map((c) => (
            <CardFace
              key={c}
              card={c}
              size="md"
              selected={selected.includes(c)}
              onClick={() =>
                setSelected((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))
              }
            />
          ))}
        </div>
      )}
    </Sheet>
  )
}
