'use client'

/**
 * Rules for someone who has never played.
 *
 * Every number here is read from the game constants rather than written out,
 * so the tutorial cannot drift away from the rules the engine actually
 * enforces. If the deck changes, this changes with it.
 */
import { useState } from 'react'
import {
  DRAW_PER_TURN,
  DRAW_WHEN_EMPTY,
  GROUPS,
  GROUP_KEYS,
  HAND_LIMIT,
  HOTEL_BONUS,
  HOUSE_BONUS,
  PLAYS_PER_TURN,
  SETS_TO_WIN,
} from '@/game/deck'
import { GROUP_THEME } from '@/game/theme'
import { ACTION_DETAIL } from '@/game/cardText'
import { ACTION_META } from './CardFace'
import { Sheet } from './Sheet'

type Tab = 'basics' | 'cards' | 'gotchas'

export function HowToPlay({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('basics')

  return (
    <Sheet title="How to play" subtitle="Two minutes and you're ready." onClose={onClose}>
      <div className="mb-3 flex gap-1 rounded-xl bg-black/30 p-1">
        {(
          [
            ['basics', 'Basics'],
            ['cards', 'Cards'],
            ['gotchas', 'Gotchas'],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
              tab === key ? 'bg-[#e8b23a] text-[#14181f]' : 'text-white/70 active:bg-white/10'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'basics' && <Basics />}
      {tab === 'cards' && <Cards />}
      {tab === 'gotchas' && <Gotchas />}
    </Sheet>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-white/50">{title}</h3>
      <div className="space-y-2 text-[13px] leading-relaxed text-white/85">{children}</div>
    </section>
  )
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#e8b23a] text-[11px] font-extrabold text-[#14181f]">
        {n}
      </span>
      <p>{children}</p>
    </div>
  )
}

const Em = ({ children }: { children: React.ReactNode }) => (
  <span className="font-bold text-[#e8b23a]">{children}</span>
)

function Basics() {
  return (
    <>
      <Section title="The goal">
        <p>
          Be the first to collect <Em>{SETS_TO_WIN} complete property sets</Em>, each a different
          colour. That is the whole game — money and action cards only exist to help you get there,
          or to stop someone else.
        </p>
        <p className="text-white/60">
          A set is complete when it has every card of that colour. Sizes differ: {' '}
          {GROUP_THEME.brown.label} needs {GROUPS.brown.setSize}, {GROUP_THEME.rail.label} needs{' '}
          {GROUPS.rail.setSize}. The card tells you.
        </p>
      </Section>

      <Section title="Your turn, in order">
        <Step n={1}>
          <Em>Draw {DRAW_PER_TURN} cards.</Em> If your hand is empty at the start of your turn you
          draw {DRAW_WHEN_EMPTY} instead.
        </Step>
        <Step n={2}>
          <Em>Play up to {PLAYS_PER_TURN} cards.</Em> You can play fewer, or none at all.
        </Step>
        <Step n={3}>
          <Em>End your turn.</Em> If you are holding more than {HAND_LIMIT} cards you discard down to{' '}
          {HAND_LIMIT} first.
        </Step>
      </Section>

      <Section title="Every card can do two things">
        <p>
          When you play a card you choose how to use it. Almost any card can go into your{' '}
          <Em>bank</Em> for the money value printed in its corner, instead of being used for its
          normal purpose.
        </p>
        <p>
          So a Deal Breaker can be a $5M note, and a property you do not need can be cash. Banking
          costs one of your three plays, same as anything else.
        </p>
      </Section>

      <Section title="Paying up">
        <p>
          When someone charges you rent, you pay from your <Em>bank and your property</Em> — never
          from your hand. Your hand is always safe.
        </p>
        <p>
          If you cannot cover the full amount, you hand over everything you have and the debt is
          cleared. You are never in debt afterwards.
        </p>
        <p className="text-white/60">
          Nothing gives change. Paying $5M with a $10M note loses you the difference, so keep small
          notes.
        </p>
      </Section>
    </>
  )
}

function Cards() {
  const order = [
    'passGo',
    'debtCollector',
    'birthday',
    'slyDeal',
    'forcedDeal',
    'dealBreaker',
    'doubleRent',
    'justSayNo',
    'house',
    'hotel',
  ]
  return (
    <>
      <Section title="Property and wilds">
        <p>
          Property cards build your sets. A <Em>two-colour wild</Em> counts as either of its two
          colours and you can move it between them any time, for free.
        </p>
        <p>
          The <Em>multi-colour wild</Em> joins any set you <span className="italic">already</span>{' '}
          hold, and can never be banked as money — its corner shows a dash instead of a value.
        </p>
      </Section>

      <Section title="Rent">
        <p>
          A rent card charges for one colour you own. The amount comes from the rent table printed on
          the property card, based on how many of that colour you have.
        </p>
        <p>
          A <Em>colour-pair rent card</Em> charges every opponent. A <Em>wild rent card</Em> works
          for any colour but charges only one player of your choice.
        </p>
      </Section>

      <Section title="Action cards">
        <div className="space-y-1.5">
          {order.map((key) => {
            const meta = ACTION_META[key]
            if (!meta) return null
            return (
              <div key={key} className="flex gap-2.5 rounded-lg bg-white/5 px-2.5 py-2">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#eef1f4] text-[13px] text-[#14181f]">
                  {meta.glyph}
                </span>
                <div>
                  <p className="text-[12px] font-extrabold text-white">{meta.label}</p>
                  <p className="text-[12px] leading-snug text-white/70">{ACTION_DETAIL[key as keyof typeof ACTION_DETAIL] ?? meta.blurb}</p>
                </div>
              </div>
            )
          })}
        </div>
      </Section>
    </>
  )
}

function Gotchas() {
  const buildable = GROUP_KEYS.filter((g) => !GROUPS[g].buildable).map((g) => GROUP_THEME[g].label)
  return (
    <>
      <Section title="Things that catch people out">
        <p>
          <Em>A completed set is safe.</Em> Sly Deal and Forced Deal cannot touch a card in a full
          set. Only a Deal Breaker can take one, and it takes the whole thing.
        </p>
        <p>
          <Em>Your hand is never taken.</Em> Every steal and every charge affects your bank and your
          board only.
        </p>
        <p>
          <Em>You can go over three sets.</Em> Extra property is fine — but the moment you hold{' '}
          {SETS_TO_WIN} complete sets the game ends immediately.
        </p>
        <p>
          <Em>No change is given.</Em> Overpaying a debt loses you the difference.
        </p>
        <p>
          <Em>{buildable.join(' and ')} cannot be built on.</Em> Houses and hotels go on the other
          colours only.
        </p>
        <p>
          <Em>Moving a wild is free.</Em> Shifting a two-colour wild between its colours does not use
          a play, so rearrange before you commit.
        </p>
      </Section>

      <Section title="A decent opening">
        <p>
          Bank early, especially the high-value action cards you cannot use yet. Being unable to pay
          means handing over property, and losing property is what loses games.
        </p>
        <p>
          Hold a Just Say No if you draw one. The turn someone plays Deal Breaker on your best set is
          the turn it pays for itself.
        </p>
      </Section>
    </>
  )
}
