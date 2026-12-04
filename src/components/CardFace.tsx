'use client'

/**
 * Card faces modelled on the physical card layout:
 *
 *   ┌──────────────┐
 *   │ (4M)         │   value badge, top-left, circled
 *   │ ┌──────────┐ │
 *   │ │  CEDAR   │ │   colour band with the property name
 *   │ └──────────┘ │
 *   │  RENT        │
 *   │  1      $2M  │   rent ladder — the thing that makes the physical
 *   │  2      $4M  │   card readable without asking anyone
 *   │  3      $7M  │
 *   │        (4M)  │   badge repeated bottom-right, rotated
 *   └──────────────┘
 *
 * The rent ladder only renders at `md` and above; at `sm` there is not enough
 * room for it to be legible, so those cards show band + name + value only.
 */
import type { CSSProperties } from 'react'
import type { CardId, GroupKey } from '@/game/types'
import { GROUPS, HOTEL_BONUS, HOUSE_BONUS, getCard } from '@/game/deck'
import { GROUP_THEME, inkFor, readableOn } from '@/game/theme'

/** Each denomination has its own tint, as on the printed cards. */
export const MONEY_TINT: Record<number, string> = {
  1: '#d8cca0',
  2: '#e3d3c6',
  3: '#cbe3d2',
  4: '#bdd9e2',
  5: '#c6b7dc',
  10: '#f0c96b',
}

export const ACTION_META: Record<string, { label: string; glyph: string; blurb: string }> = {
  passGo: { label: 'PASS GO', glyph: '➜', blurb: 'Draw 2 extra cards' },
  slyDeal: { label: 'SLY DEAL', glyph: '☝', blurb: 'Steal a property not in a full set' },
  forcedDeal: { label: 'FORCED DEAL', glyph: '⇄', blurb: 'Swap a property with a rival' },
  dealBreaker: { label: 'DEAL BREAKER', glyph: '✹', blurb: 'Take a complete set, buildings and all' },
  debtCollector: { label: 'DEBT COLLECTOR', glyph: '$', blurb: 'Charge one rival $5M' },
  birthday: { label: 'BIRTHDAY', glyph: '★', blurb: 'Every rival pays you $2M' },
  justSayNo: { label: 'JUST SAY NO!', glyph: '✋', blurb: 'Cancel an action played against you' },
  doubleRent: { label: 'DOUBLE RENT', glyph: '×2', blurb: 'Doubles rent. Uses 2 plays' },
  house: { label: 'HOUSE', glyph: '⌂', blurb: `Add $${HOUSE_BONUS}M rent to a full set` },
  hotel: { label: 'HOTEL', glyph: '🏨', blurb: `Add $${HOTEL_BONUS}M rent after a house` },
}

/**
 * Short human name for a card, for log lines and sheet copy.
 * The engine has its own copy for server-side log messages; this one is for
 * anything the client composes.
 */
export function cardLabel(card: CardId): string {
  const c = getCard(card)
  switch (c.kind) {
    case 'money':
      return `$${c.bankValue}M`
    case 'property':
      return c.name
    case 'wild':
      return c.isMultiWild
        ? 'a multi-colour wild'
        : `a ${c.groups.map((g) => GROUP_THEME[g].label).join('/')} wild`
    case 'rent':
      return c.isWildRent
        ? 'Wild Rent'
        : `${c.groups.map((g) => GROUP_THEME[g].label).join('/')} Rent`
    case 'action':
      return ACTION_META[c.action].label
  }
}

/** Tint for a banked value, so a rival's bank reads at a glance. */
export const moneyTint = (value: number): string => MONEY_TINT[value] ?? '#d8cca0'

export type CardSize = 'sm' | 'md' | 'lg'

/** Diameter of the circled corner value badge. */
const badgeSize = (base: number) => Math.round(base * 2.1)

const DIMS: Record<CardSize, { w: number; h: number; base: number }> = {
  sm: { w: 52, h: 76, base: 6.4 },
  md: { w: 78, h: 114, base: 8 },
  lg: { w: 124, h: 180, base: 11 },
}

export function CardFace({
  card,
  size = 'md',
  selected = false,
  dimmed = false,
  onClick,
  badge,
  dragging = false,
  enter,
}: {
  card: CardId
  size?: CardSize
  selected?: boolean
  dimmed?: boolean
  onClick?: () => void
  badge?: string
  dragging?: boolean
  /**
   * How this card arrived, so the movement reports the event: `deal` for a card
   * coming off the deck into your hand, `land` for one being put down on the
   * table, `flip` for the discard pile. `delay` staggers a batch.
   */
  enter?: { how: 'deal' | 'land' | 'flip'; delay?: number } | null
}) {
  const c = getCard(card)
  const d = DIMS[size]
  const showDetail = size !== 'sm'
  const enterClass = enter ? { deal: 'deal-in', land: 'land', flip: 'flip-in' }[enter.how] : ''

  const shell: CSSProperties = {
    width: d.w,
    height: d.h,
    borderRadius: Math.round(d.w * 0.09),
    background: '#fffdf7',
    /*
     * A card is always ink on paper, wherever it is mounted. Without this the
     * face inherits the surrounding text colour — dark on the table, light
     * inside a sheet — and any element that does not set its own colour (the
     * action glyph, for one) turns white on white.
     */
    color: '#14181f',
    border: '1px solid rgba(0,0,0,.16)',
    boxShadow: selected
      ? '0 0 0 3px #ffc53d, 0 8px 18px rgba(0,0,0,.4)'
      : dragging
        ? '0 14px 28px rgba(0,0,0,.45)'
        : '0 1px 4px rgba(0,0,0,.28)',
    transform: selected ? 'translateY(-10px)' : undefined,
    opacity: dimmed ? 0.45 : 1,
    transition: dragging ? 'none' : 'transform 120ms ease, box-shadow 120ms ease, opacity 120ms ease',
    // Left/right keep the card edge; top/bottom reserve room for the badges.
    padding: `${badgeSize(d.base) + 3}px ${Math.round(d.w * 0.055)}px`,
    overflow: 'hidden',
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-label={ariaLabel(card)}
      className={`relative flex flex-col text-left disabled:cursor-default ${enterClass}`}
      style={enter?.delay ? { ...shell, animationDelay: `${enter.delay}ms` } : shell}
    >
      <ValueBadge value={c.bankValue} base={d.base} corner="tl" />

      {c.kind === 'money' && <MoneyBody value={c.bankValue} d={d} />}

      {c.kind === 'property' && (
        <PropertyBody group={c.group} name={c.name} d={d} showDetail={showDetail} />
      )}

      {c.kind === 'wild' && (
        <WildBody groups={c.groups} isMulti={c.isMultiWild} d={d} showDetail={showDetail} />
      )}

      {c.kind === 'rent' && (
        <RentBody groups={c.groups} isWild={c.isWildRent} d={d} showDetail={showDetail} />
      )}

      {c.kind === 'action' && <ActionBody action={c.action} d={d} showDetail={showDetail} />}

      <ValueBadge value={c.bankValue} base={d.base} corner="br" />

      {badge && (
        <span
          className="absolute left-1/2 top-0.5 -translate-x-1/2 rounded bg-black/75 px-1 font-bold text-white"
          style={{ fontSize: d.base - 0.6 }}
        >
          {badge}
        </span>
      )}
    </button>
  )
}

/** The circled money value, repeated in opposite corners like the real card. */
function ValueBadge({
  value,
  base,
  corner,
}: {
  value: number
  base: number
  corner: 'tl' | 'br'
}) {
  const size = badgeSize(base)
  const unbankable = value <= 0
  return (
    <span
      className="absolute grid place-items-center rounded-full font-extrabold"
      style={{
        width: size,
        height: size,
        fontSize: base - 1.4,
        top: corner === 'tl' ? 2 : undefined,
        left: corner === 'tl' ? 2 : undefined,
        bottom: corner === 'br' ? 2 : undefined,
        right: corner === 'br' ? 2 : undefined,
        transform: corner === 'br' ? 'rotate(180deg)' : undefined,
        background: unbankable ? '#e6e2d8' : '#fff',
        color: unbankable ? '#57544a' : '#14181f',
        border: '1.5px solid rgba(0,0,0,.35)',
        lineHeight: 1,
      }}
    >
      {unbankable ? '—' : `${value}M`}
    </span>
  )
}

function MoneyBody({ value, d }: { value: number; d: (typeof DIMS)[CardSize] }) {
  const circle = Math.round(d.w * 0.56)
  return (
    <div
      className="flex flex-1 items-center justify-center rounded"
      style={{ background: MONEY_TINT[value] ?? '#ddd', margin: 1 }}
    >
      <span
        className="grid place-items-center rounded-full font-extrabold text-[#14181f]"
        style={{
          width: circle,
          height: circle,
          fontSize: d.base * 1.5,
          border: '2px solid rgba(0,0,0,.55)',
          background: 'rgba(255,255,255,.35)',
        }}
      >
        {value}M
      </span>
    </div>
  )
}

/** Colour band + name, as on every property card. */
function TitleBand({
  label,
  hex,
  glyph,
  d,
  small,
}: {
  label: string
  hex: string
  glyph?: string
  d: (typeof DIMS)[CardSize]
  small?: boolean
}) {
  // White was hardcoded here and failed on seven of the ten property colours —
  // 1.58 on yellow. The readable choice is computed from the band itself.
  const fg = readableOn(hex)
  return (
    <div
      className="flex items-center justify-center gap-0.5 rounded-sm text-center font-extrabold uppercase"
      style={{
        color: fg,
        background: hex,
        fontSize: small ? d.base - 1.2 : d.base,
        padding: `${Math.round(d.base * 0.34)}px 2px`,
        letterSpacing: 0.2,
        lineHeight: 1.05,
        textShadow: fg === '#ffffff' ? '0 1px 1.5px rgba(0,0,0,.35)' : 'none',
      }}
    >
      {glyph && <span style={{ fontSize: d.base + 1 }}>{glyph}</span>}
      <span>{label}</span>
    </div>
  )
}

/** The rent table. This is what makes a card self-explanatory. */
function RentLadder({
  group,
  d,
  compact,
}: {
  group: GroupKey
  d: (typeof DIMS)[CardSize]
  compact?: boolean
}) {
  const def = GROUPS[group]
  const fs = compact ? d.base - 2.2 : d.base - 1
  return (
    <div className="mt-auto" style={{ fontSize: fs, lineHeight: 1.25 }}>
      <div className="font-bold uppercase tracking-wide text-[#6b7280]" style={{ fontSize: fs - 0.4 }}>
        Rent
      </div>
      {def.rent.map((amount, i) => {
        const n = i + 1
        const full = n === def.setSize
        return (
          <div key={n} className="flex items-baseline justify-between gap-1">
            <span className="font-bold text-[#14181f]">
              {n}
              {full && def.setSize > 1 ? ' ✦' : ''}
            </span>
            <span className="font-extrabold text-[#14181f]">${amount}M</span>
          </div>
        )
      })}
    </div>
  )
}

function PropertyBody({
  group,
  name,
  d,
  showDetail,
}: {
  group: GroupKey
  name: string
  d: (typeof DIMS)[CardSize]
  showDetail: boolean
}) {
  const t = GROUP_THEME[group]
  return (
    <>
      <TitleBand label={name} hex={t.hex} glyph={t.glyph} d={d} />
      {showDetail ? (
        <RentLadder group={group} d={d} compact />
      ) : (
        <div className="mt-auto text-center font-bold text-[#6b7280]" style={{ fontSize: d.base - 1 }}>
          {t.label}
        </div>
      )}
    </>
  )
}

function WildBody({
  groups,
  isMulti,
  d,
  showDetail,
}: {
  groups: GroupKey[]
  isMulti: boolean
  d: (typeof DIMS)[CardSize]
  showDetail: boolean
}) {
  if (isMulti) {
    return (
      <>
        <TitleBand
          label="Wild — any set"
          hex="#6b7280"
          glyph="✳"
          d={d}
          small
        />
        <div
          className="mt-1 flex flex-wrap justify-center gap-[2px]"
          aria-hidden="true"
        >
          {groups.map((g) => (
            <span
              key={g}
              style={{
                width: Math.round(d.w * 0.13),
                height: Math.round(d.w * 0.13),
                background: GROUP_THEME[g].hex,
                borderRadius: 2,
              }}
            />
          ))}
        </div>
        {showDetail && (
          <div
            className="mt-auto text-center font-bold leading-tight text-[#6b7280]"
            style={{ fontSize: d.base - 1.6 }}
          >
            Joins a set you already hold
          </div>
        )}
      </>
    )
  }

  const [a, b] = groups
  return (
    <>
      <TitleBand label="Wild" hex={GROUP_THEME[a].hex} glyph="⧫" d={d} small />
      <div className="flex" style={{ height: Math.round(d.base * 0.7) }}>
        <span className="flex-1" style={{ background: GROUP_THEME[a].hex }} />
        <span className="flex-1" style={{ background: GROUP_THEME[b].hex }} />
      </div>
      {showDetail && (
        <div className="mt-auto" style={{ fontSize: d.base - 1.8, lineHeight: 1.3 }}>
          {groups.map((g) => (
            <div key={g} className="flex items-baseline justify-between gap-1">
              <span className="truncate font-bold text-[#14181f]">{GROUP_THEME[g].label}</span>
              <span className="shrink-0 font-extrabold" style={{ color: inkFor(GROUP_THEME[g].hex) }}>
                {GROUP_THEME[g].glyph}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function RentBody({
  groups,
  isWild,
  d,
  showDetail,
}: {
  groups: GroupKey[]
  isWild: boolean
  d: (typeof DIMS)[CardSize]
  showDetail: boolean
}) {
  return (
    <>
      <TitleBand label="Rent" hex={isWild ? '#c2410c' : GROUP_THEME[groups[0]].hex} glyph="⌂" d={d} />
      {isWild ? (
        <>
          <div className="mt-1 flex flex-wrap justify-center gap-[2px]" aria-hidden="true">
            {groups.map((g) => (
              <span
                key={g}
                style={{
                  width: Math.round(d.w * 0.13),
                  height: Math.round(d.w * 0.13),
                  background: GROUP_THEME[g].hex,
                  borderRadius: 2,
                }}
              />
            ))}
          </div>
          {showDetail && (
            <div
              className="mt-auto text-center font-bold leading-tight text-[#6b7280]"
              style={{ fontSize: d.base - 1.6 }}
            >
              Any one set · charge one rival
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex" style={{ height: Math.round(d.base * 0.8) }}>
            {groups.map((g) => (
              <span key={g} className="flex-1" style={{ background: GROUP_THEME[g].hex }} />
            ))}
          </div>
          {showDetail && (
            <div className="mt-auto" style={{ fontSize: d.base - 1.6, lineHeight: 1.3 }}>
              {groups.map((g) => (
                <div key={g} className="flex items-baseline justify-between gap-1">
                  <span className="truncate font-bold text-[#14181f]">{GROUP_THEME[g].label}</span>
                  <span className="shrink-0 font-extrabold text-[#14181f]">
                    ${GROUPS[g].rent[GROUPS[g].setSize - 1]}M
                  </span>
                </div>
              ))}
              <div className="text-center font-bold text-[#6b7280]" style={{ fontSize: d.base - 2 }}>
                charges everyone
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}

function ActionBody({
  action,
  d,
  showDetail,
}: {
  action: string
  d: (typeof DIMS)[CardSize]
  showDetail: boolean
}) {
  const meta = ACTION_META[action]
  const circle = Math.round(d.w * 0.42)
  return (
    <>
      <div
        className="text-center font-bold uppercase tracking-widest text-[#6b7280]"
        style={{ fontSize: d.base - 2 }}
      >
        Action
      </div>
      <div className="flex justify-center py-0.5">
        <span
          className="grid place-items-center rounded-full"
          style={{
            width: circle,
            height: circle,
            fontSize: circle * 0.5,
            background: '#eef1f4',
            border: '1.5px solid rgba(0,0,0,.3)',
          }}
        >
          {meta.glyph}
        </span>
      </div>
      <div
        className="text-center font-extrabold uppercase leading-tight text-[#14181f]"
        style={{ fontSize: d.base - 0.8, letterSpacing: 0.2 }}
      >
        {meta.label}
      </div>
      {showDetail && (
        <div
          className="mt-auto text-center font-medium leading-tight text-[#6b7280]"
          style={{ fontSize: d.base - 2 }}
        >
          {meta.blurb}
        </div>
      )}
    </>
  )
}

function ariaLabel(card: CardId): string {
  const c = getCard(card)
  const worth = c.bankValue > 0 ? `, worth ${c.bankValue} million` : ', cannot be banked'
  switch (c.kind) {
    case 'money':
      return `${c.bankValue} million money card`
    case 'property':
      return `${c.name}, ${GROUP_THEME[c.group].label} property${worth}`
    case 'wild':
      return c.isMultiWild
        ? `Multi-colour property wild card${worth}`
        : `Wild property, ${c.groups.map((g) => GROUP_THEME[g].label).join(' or ')}${worth}`
    case 'rent':
      return c.isWildRent
        ? `Wild rent card${worth}`
        : `Rent card for ${c.groups.map((g) => GROUP_THEME[g].label).join(' and ')}${worth}`
    case 'action':
      return `${ACTION_META[c.action].label} action card${worth}`
  }
}

/** Face-down card, for the deck and opponents' hands. */
export function CardBack({ size = 'sm', label }: { size?: CardSize; label?: string }) {
  const d = DIMS[size]
  return (
    <div
      className="relative grid place-items-center font-extrabold text-white/95"
      style={{
        width: d.w,
        height: d.h,
        borderRadius: Math.round(d.w * 0.09),
        background: 'repeating-linear-gradient(45deg, #1b2a63 0 7px, #24378f 7px 14px)',
        border: '1px solid rgba(0,0,0,.3)',
        boxShadow: '0 1px 4px rgba(0,0,0,.28)',
        fontSize: d.base + 3,
      }}
    >
      {label}
    </div>
  )
}
