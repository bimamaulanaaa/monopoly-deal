'use client'

/**
 * What a card is and what it does.
 *
 * Reachable by tapping any card that is not currently playable — on your board,
 * in a bank, in a rival's tableau. A card face only has room for the essentials
 * at 78px wide; this is where the rest goes.
 */
import type { CardId, GroupKey } from '@/game/types'
import { GROUPS, getCard } from '@/game/deck'
import { GROUP_THEME } from '@/game/theme'
import { ACTION_DETAIL, ACTION_LABELS } from '@/game/cardText'
import type { PlayerView } from '@/game/view'
import { stackInView } from '@/game/view'
import { CardFace } from './CardFace'
import { Sheet } from './Sheet'

export function CardDetail({
  card,
  view,
  onClose,
}: {
  card: CardId
  /** Optional: lets the sheet say how far along YOUR set is. */
  view?: PlayerView
  onClose: () => void
}) {
  const c = getCard(card)

  return (
    <Sheet title={titleOf(card)} subtitle={kindLabel(card)} onClose={onClose}>
      {/*
        Two columns, because the game is played in landscape. Stacked, the
        180px card ate the whole sheet and pushed every word of explanation
        below the fold.
      */}
      <div className="flex gap-4">
        <div className="shrink-0">
          <CardFace card={card} size="lg" />
        </div>
        <div className="min-w-0 flex-1">
      <Fact label="Bank value">
        {c.bankValue > 0 ? (
          <>
            <span className="font-extrabold text-[#e8b23a]">${c.bankValue}M</span> if you play it into
            your bank instead of using it.
          </>
        ) : (
          'Cannot be banked. This card is only ever played as property.'
        )}
      </Fact>

      {c.kind === 'property' && <PropertyFacts group={c.group} view={view} />}

      {c.kind === 'wild' && (
        <>
          <Fact label="Counts as">
            {c.isMultiWild
              ? 'Any colour — but only a set you already hold. It cannot start a new one on its own.'
              : c.groups.map((g) => GROUP_THEME[g].label).join(' or ')}
          </Fact>
          <Fact label="Moving it">
            Shifting a wild between its colours is free and does not use one of your plays.
          </Fact>
          {!c.isMultiWild && c.groups.map((g) => <GroupLadder key={g} group={g} view={view} />)}
        </>
      )}

      {c.kind === 'rent' && (
        <>
          <Fact label="Charges for">
            {c.isWildRent
              ? 'Any one colour you own.'
              : c.groups.map((g) => GROUP_THEME[g].label).join(' or ')}
          </Fact>
          <Fact label="Who pays">
            {c.isWildRent
              ? 'One opponent of your choice.'
              : 'Every opponent, all at once.'}
          </Fact>
          <Fact label="How much">
            Whatever that colour is renting for right now — see the rent table on the property
            cards. A house or hotel on a full set adds to it.
          </Fact>
        </>
      )}

      {c.kind === 'action' && <Fact label="What it does">{ACTION_DETAIL[c.action]}</Fact>}

      {c.kind === 'money' && (
        <Fact label="What it does">
          Pure money. It has no other use, so it goes straight to your bank and helps you survive
          rent.
        </Fact>
      )}
        </div>
      </div>
    </Sheet>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3">
      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-white/45">{label}</p>
      <p className="text-[13px] leading-relaxed text-white/85">{children}</p>
    </div>
  )
}

function PropertyFacts({ group, view }: { group: GroupKey; view?: PlayerView }) {
  const def = GROUPS[group]
  return (
    <>
      <Fact label="Set">
        {GROUP_THEME[group].label} — {def.setSize} cards make a complete set.
        {!def.buildable && ' Houses and hotels cannot be built on this one.'}
      </Fact>
      <GroupLadder group={group} view={view} />
    </>
  )
}

/** The rent table, with your own progress marked. */
function GroupLadder({ group, view }: { group: GroupKey; view?: PlayerView }) {
  const def = GROUPS[group]
  const held = view ? (stackInView(view.you, group)?.cards.length ?? 0) : null
  const t = GROUP_THEME[group]

  return (
    <div className="mb-3">
      <p className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
        <span
          className="inline-block h-2.5 w-2.5 rounded-sm"
          style={{ background: t.hex }}
          aria-hidden="true"
        />
        {t.label} rent
      </p>
      <div className="overflow-hidden rounded-lg bg-white/5">
        {def.rent.map((amount, i) => {
          const n = i + 1
          const mine = held === n
          return (
            <div
              key={n}
              className="flex items-center justify-between px-2.5 py-1.5 text-[12px]"
              style={{
                background: mine ? 'rgba(232,178,58,.16)' : undefined,
                borderTop: i === 0 ? undefined : '1px solid rgba(255,255,255,.06)',
              }}
            >
              <span className="text-white/75">
                {n} card{n === 1 ? '' : 's'}
                {n === def.setSize ? ' — full set' : ''}
                {mine && <span className="ml-1.5 font-bold text-[#e8b23a]">you are here</span>}
              </span>
              <span className="font-extrabold text-white">${amount}M</span>
            </div>
          )
        })}
      </div>
      {held === 0 && <p className="mt-1 text-[11px] text-white/45">You hold none of these yet.</p>}
    </div>
  )
}

function titleOf(card: CardId): string {
  const c = getCard(card)
  switch (c.kind) {
    case 'money':
      return `$${c.bankValue}M`
    case 'property':
      return c.name
    case 'wild':
      return c.isMultiWild ? 'Multi-colour wild' : 'Property wild'
    case 'rent':
      return c.isWildRent ? 'Wild Rent' : 'Rent'
    case 'action':
      return ACTION_LABELS[c.action]
  }
}

function kindLabel(card: CardId): string {
  const c = getCard(card)
  switch (c.kind) {
    case 'money':
      return 'Money card'
    case 'property':
      return `${GROUP_THEME[c.group].label} property`
    case 'wild':
      return 'Property card'
    case 'rent':
      return 'Rent card'
    case 'action':
      return 'Action card'
  }
}

