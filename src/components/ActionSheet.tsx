'use client'

/**
 * Tap a card in hand -> this offers only what that card can legally do right
 * now. Multi-step actions (Sly Deal, Forced Deal, Deal Breaker, Rent) chain
 * their pickers inside the same sheet so the player never loses context.
 *
 * Legality shown here is a convenience filter over the redacted view. The
 * server engine is still the authority — every option round-trips through it.
 */
import { useState } from 'react'
import type { CardId, GroupKey, PlayerId } from '@/game/types'
import type { Move } from '@/game/moves'
import { GROUPS, getCard } from '@/game/deck'
import { GROUP_THEME } from '@/game/theme'
import { ACTION_LABELS } from '@/game/cardText'
import { type PlayerView, seatById, stackInView } from '@/game/view'
import { legalGroupsForView } from '@/game/hints'
import { CardFace } from './CardFace'
import { Row, Sheet } from './Sheet'

type Step =
  | { k: 'options' }
  | { k: 'group'; purpose: 'play' | 'rent' | 'build' }
  | { k: 'target'; purpose: 'debt' | 'sly' | 'forced' | 'breaker' | 'rent'; group?: GroupKey }
  | { k: 'theirCard'; purpose: 'sly' | 'forced'; target: PlayerId }
  | { k: 'ownCard'; target: PlayerId; theirCard: CardId }
  | { k: 'theirSet'; target: PlayerId }
  // Offered after the group (and target) are settled, when the player holds a
  // Double The Rent and can afford the extra play it costs.
  | { k: 'boost'; group: GroupKey; target?: PlayerId }

export function ActionSheet({
  view,
  card,
  onClose,
  submit,
}: {
  view: PlayerView
  card: CardId
  onClose: () => void
  submit: (move: Move) => boolean | void | Promise<void>
}) {
  const [step, setStep] = useState<Step>({ k: 'options' })
  const c = getCard(card)
  const me = view.you
  const opponents = view.opponents.filter((p) => !p.forfeited)

  const run = (move: Move) => {
    submit(move)
    onClose()
  }

  const bankRow =
    c.bankValue > 0 ? (
      <Row label="Put in bank" hint={`+$${c.bankValue}M`} onClick={() => run({ type: 'bank', card })} />
    ) : null

  const setHint = (group: GroupKey) =>
    `${stackInView(me, group)?.cards.length ?? 0}/${GROUPS[group].setSize}`

  /** Double The Rent cards in hand. Each one spent costs an extra play. */
  const doubleRentCards = me.hand.filter((id) => {
    const dc = getCard(id)
    return dc.kind === 'action' && dc.action === 'doubleRent'
  })
  /** The rent itself costs 1 play, so the rest of the budget caps the doubling. */
  const affordableDoubles = Math.max(0, Math.min(doubleRentCards.length, view.playsRemaining - 1))

  /**
   * Finish a rent play. If doubling is possible, ask first — otherwise this is
   * the only place a Double The Rent could ever be spent, and the card sat
   * unusable in hand.
   */
  const finishRent = (group: GroupKey, target?: PlayerId) => {
    if (affordableDoubles > 0) {
      setStep({ k: 'boost', group, target })
      return
    }
    run(target ? { type: 'rent', card, group, target } : { type: 'rent', card, group })
  }

  // ---- options -----------------------------------------------------------
  if (step.k === 'options') {
    const rows: React.ReactNode[] = []

    if (c.kind === 'property') {
      rows.push(
        <Row
          key="play"
          label={`Play into ${GROUP_THEME[c.group].label}`}
          hint={setHint(c.group)}
          onClick={() => run({ type: 'playProperty', card, group: c.group })}
        />,
      )
    }

    if (c.kind === 'wild') {
      const allowed = legalGroupsForView(view, card)
      rows.push(
        <Row
          key="play"
          label="Play as property"
          hint={allowed.length ? `${allowed.length} group${allowed.length === 1 ? '' : 's'}` : 'no valid group'}
          disabled={allowed.length === 0}
          onClick={() => setStep({ k: 'group', purpose: 'play' })}
        />,
      )
    }

    if (c.kind === 'rent') {
      const owned = c.groups.filter((g) => {
        const s = stackInView(me, g)
        return s && s.cards.length > 0
      })
      rows.push(
        <Row
          key="rent"
          label="Charge rent"
          hint={owned.length ? `${owned.length} group${owned.length === 1 ? '' : 's'}` : 'you own none'}
          disabled={owned.length === 0}
          onClick={() => setStep({ k: 'group', purpose: 'rent' })}
        />,
      )
    }

    if (c.kind === 'action') {
      switch (c.action) {
        case 'passGo':
          rows.push(<Row key="a" label="Play Pass Go" hint="draw 2" onClick={() => run({ type: 'passGo', card })} />)
          break
        case 'birthday':
          rows.push(
            <Row key="a" label="Play Birthday" hint="everyone pays $2M" onClick={() => run({ type: 'birthday', card })} />,
          )
          break
        case 'debtCollector':
          rows.push(<Row key="a" label="Charge someone $5M" onClick={() => setStep({ k: 'target', purpose: 'debt' })} />)
          break
        case 'slyDeal':
          rows.push(<Row key="a" label="Steal a property" onClick={() => setStep({ k: 'target', purpose: 'sly' })} />)
          break
        case 'forcedDeal':
          rows.push(<Row key="a" label="Swap a property" onClick={() => setStep({ k: 'target', purpose: 'forced' })} />)
          break
        case 'dealBreaker':
          rows.push(
            <Row key="a" label="Steal a complete set" onClick={() => setStep({ k: 'target', purpose: 'breaker' })} />,
          )
          break
        case 'house':
        case 'hotel': {
          const groups = legalGroupsForView(view, card)
          rows.push(
            <Row
              key="a"
              label={`Build a ${c.action}`}
              hint={groups.length ? undefined : 'no eligible set'}
              disabled={groups.length === 0}
              onClick={() => setStep({ k: 'group', purpose: 'build' })}
            />,
          )
          break
        }
        case 'justSayNo':
          rows.push(
            <Row key="a" label="Keep for defence" hint="playable only when attacked" disabled onClick={() => {}} />,
          )
          break
        case 'doubleRent':
          rows.push(
            <Row
              key="a"
              label="Tap a Rent card to use this"
              hint={view.playsRemaining >= 2 ? 'doubles it, costs 2 plays' : 'needs 2 plays'}
              disabled
              onClick={() => {}}
            />,
          )
          break
      }
    }

    return (
      <Sheet
        title={cardTitle(card)}
        subtitle={`${view.playsRemaining} play${view.playsRemaining === 1 ? '' : 's'} left`}
        onClose={onClose}
      >
        {/* Card beside the choices, not above them: landscape has width. */}
        <div className="flex gap-4">
          <div className="shrink-0">
            <CardFace card={card} size="lg" />
          </div>
          <div className="min-w-0 flex-1">
            {rows}
            {bankRow}
          </div>
        </div>
      </Sheet>
    )
  }

  // ---- pick a group -------------------------------------------------------
  if (step.k === 'group') {
    let groups: GroupKey[] = []
    if (step.purpose === 'play' || step.purpose === 'build') {
      groups = legalGroupsForView(view, card)
    } else if (step.purpose === 'rent' && c.kind === 'rent') {
      groups = c.groups.filter((g) => {
        const s = stackInView(me, g)
        return s && s.cards.length > 0
      })
    }

    return (
      <Sheet title="Which group?" onClose={onClose}>
        {groups.map((g) => (
          <Row
            key={g}
            label={GROUP_THEME[g].label}
            hint={step.purpose === 'rent' ? `$${stackInView(me, g)?.rent ?? 0}M rent` : setHint(g)}
            onClick={() => {
              if (step.purpose === 'play') run({ type: 'playProperty', card, group: g })
              else if (step.purpose === 'build') run({ type: 'playBuilding', card, group: g })
              else if (c.kind === 'rent' && c.isWildRent) setStep({ k: 'target', purpose: 'rent', group: g })
              else finishRent(g)
            }}
          />
        ))}
      </Sheet>
    )
  }

  // ---- pick a player ------------------------------------------------------
  if (step.k === 'target') {
    const eligible = opponents.filter((o) => {
      if (step.purpose === 'sly' || step.purpose === 'forced') {
        return o.board.some((s) => !s.complete && s.cards.length > 0)
      }
      if (step.purpose === 'breaker') return o.board.some((s) => s.complete)
      return true
    })

    return (
      <Sheet title="Which player?" onClose={onClose}>
        {eligible.length === 0 && (
          <p className="py-6 text-center text-sm text-white/60">No one is a valid target for that.</p>
        )}
        {eligible.map((o) => (
          <Row
            key={o.id}
            label={o.name}
            hint={`${o.completedSets} sets · $${o.bankTotal}M`}
            onClick={() => {
              if (step.purpose === 'debt') run({ type: 'debtCollector', card, target: o.id })
              else if (step.purpose === 'rent' && step.group) finishRent(step.group, o.id)
              else if (step.purpose === 'breaker') setStep({ k: 'theirSet', target: o.id })
              else setStep({ k: 'theirCard', purpose: step.purpose === 'sly' ? 'sly' : 'forced', target: o.id })
            }}
          />
        ))}
      </Sheet>
    )
  }

  // ---- pick one of their loose properties ---------------------------------
  if (step.k === 'theirCard') {
    const victim = seatById(view, step.target)
    const loose = victim?.board.filter((s) => !s.complete).flatMap((s) => s.cards) ?? []
    return (
      <Sheet title={`Take from ${victim?.name ?? 'them'}`} subtitle="Cards in a completed set are safe." onClose={onClose}>
        <div className="flex flex-wrap gap-2">
          {loose.map((id) => (
            <CardFace
              key={id}
              card={id}
              size="md"
              onClick={() => {
                if (step.purpose === 'sly') run({ type: 'slyDeal', card, target: step.target, targetCard: id })
                else setStep({ k: 'ownCard', target: step.target, theirCard: id })
              }}
            />
          ))}
        </div>
      </Sheet>
    )
  }

  // ---- pick one of your own to give away ----------------------------------
  if (step.k === 'ownCard') {
    const mine = me.board.filter((s) => !s.complete).flatMap((s) => s.cards)
    return (
      <Sheet title="Give which of yours?" onClose={onClose}>
        {mine.length === 0 && (
          <p className="py-6 text-center text-sm text-white/60">You have no loose property to trade.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {mine.map((id) => (
            <CardFace
              key={id}
              card={id}
              size="md"
              onClick={() =>
                run({ type: 'forcedDeal', card, target: step.target, targetCard: step.theirCard, ownCard: id })
              }
            />
          ))}
        </div>
      </Sheet>
    )
  }

  // ---- double the rent? ----------------------------------------------------
  if (step.k === 'boost') {
    const base = stackInView(me, step.group)?.rent ?? 0
    const choices = Array.from({ length: affordableDoubles + 1 }, (_, n) => n)

    return (
      <Sheet
        title="Double the rent?"
        subtitle={`${GROUP_THEME[step.group].label} rents for $${base}M. Each Double The Rent costs one extra play.`}
        onClose={onClose}
      >
        <div className="mb-3 flex justify-center gap-2">
          <CardFace card={card} size="md" />
          {doubleRentCards.slice(0, affordableDoubles).map((id) => (
            <CardFace key={id} card={id} size="md" />
          ))}
        </div>
        {choices.map((n) => {
          const amount = base * 2 ** n
          const plays = 1 + n
          return (
            <Row
              key={n}
              label={n === 0 ? `Charge $${amount}M` : `Double ×${2 ** n} → $${amount}M`}
              hint={`${plays} play${plays === 1 ? '' : 's'} of ${view.playsRemaining}`}
              onClick={() =>
                run({
                  type: 'rent',
                  card,
                  group: step.group,
                  ...(step.target ? { target: step.target } : {}),
                  ...(n > 0 ? { doubleWith: doubleRentCards.slice(0, n) } : {}),
                })
              }
            />
          )
        })}
      </Sheet>
    )
  }

  // ---- pick a complete set to break ---------------------------------------
  const victim = seatById(view, step.target)
  const sets = victim?.board.filter((s) => s.complete) ?? []
  return (
    <Sheet title={`Break ${victim?.name ?? 'their'} set`} onClose={onClose}>
      {sets.map((s) => (
        <Row
          key={s.group}
          label={GROUP_THEME[s.group].label}
          hint={`${s.cards.length} cards${s.house ? ' + house' : ''}${s.hotel ? ' + hotel' : ''}`}
          onClick={() => run({ type: 'dealBreaker', card, target: step.target, group: s.group })}
        />
      ))}
    </Sheet>
  )
}

function cardTitle(card: CardId): string {
  const c = getCard(card)
  if (c.kind === 'property') return c.name
  if (c.kind === 'money') return `$${c.bankValue}M`
  if (c.kind === 'wild') return c.isMultiWild ? 'Multi Wild' : 'Wild Property'
  if (c.kind === 'rent') return c.isWildRent ? 'Wild Rent' : 'Rent'
  // This used to return the raw enum key, so the sheet was headed "passGo".
  return ACTION_LABELS[c.action]
}
