'use client'

/**
 * The table. Purely a function of a redacted PlayerView plus a submit callback,
 * so the same component serves local pass-and-play and online play.
 *
 * `passAndPlay` gates the screen behind a "pass the phone" step whenever the
 * acting seat changes. Online, every view already belongs to one device, so the
 * gate is off and the waiting banner takes over instead.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CardId, GroupKey, LogEntry, PlayerId } from '@/game/types'
import type { Move } from '@/game/moves'
import { GROUPS, SETS_TO_WIN, getCard } from '@/game/deck'
import { GROUP_THEME, readableOn } from '@/game/theme'
import {
  type PlayerView,
  type PublicPlayerView,
  type PublicStack,
  nameInView,
  seatById,
  stackInView,
} from '@/game/view'
import { type DropZone, dropZonesForView, groupZone, resolveBoardDropView } from '@/game/hints'
import { CardBack, CardFace, moneyTint } from './CardFace'
import { ActionSheet } from './ActionSheet'
import { PendingPanel } from './PendingPanel'
import { BigButton, Row, Sheet } from './Sheet'
import { HowToPlay } from './HowToPlay'
import { CardDetail } from './CardDetail'
import { isMuted, play, setMuted, soundForMove } from '@/lib/sound'
import { useCardDrag } from './useCardDrag'
import { useNewcomers } from './useNewcomers'
import { WinScreen } from './WinScreen'
import { ChatBar, ChatFeed, TableTalk, ThrowOverlay } from './TableTalk'
import type { ChatMessage } from '@/server/room'

export function GameTable({
  view,
  submit,
  error,
  clearError,
  passAndPlay = false,
  onNewGame,
  connection,
  waitingOnBot = false,
  messages,
  onSay,
}: {
  view: PlayerView
  submit: (move: Move) => boolean | void | Promise<void>
  error: string | null
  clearError: () => void
  passAndPlay?: boolean
  onNewGame?: () => void
  /** Online only: shown in the header so a stalled poll is visible. */
  connection?: 'live' | 'syncing' | 'offline'
  /** Solo only: a bot is taking its turn, so the wait is explained. */
  waitingOnBot?: boolean
  /** Online only: table talk. Omitted offline, where there is nobody to talk to. */
  messages?: ChatMessage[]
  onSay?: (kind: 'say' | 'emote' | 'throw', body: string, target?: string) => Promise<void>
}) {
  const [openCard, setOpenCard] = useState<CardId | null>(null)
  const [wildCard, setWildCard] = useState<CardId | null>(null)
  const [chooseFor, setChooseFor] = useState<{ card: CardId; groups: GroupKey[] } | null>(null)
  const [handedTo, setHandedTo] = useState<PlayerId | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [teaching, setTeaching] = useState(false)
  const [talking, setTalking] = useState(false)
  // The emoji currently armed for throwing; while set, tapping a seat throws it.
  const [aiming, setAiming] = useState<string | null>(null)
  const [hitSeat, setHitSeat] = useState<PlayerId | null>(null)
  const seenMessages = useRef(0)
  const [detail, setDetail] = useState<CardId | null>(null)
  const [quiet, setQuiet] = useState(false)
  const wasMyTurn = useRef<boolean | null>(null)
  const announcedWin = useRef(false)
  const [inspecting, setInspecting] = useState<PlayerId | null>(null)
  const [toasts, setToasts] = useState<LogEntry[]>([])
  const lastSeenSeq = useRef<number | null>(null)

  useEffect(() => {
    if (!error) return
    const t = setTimeout(clearError, 2600)
    return () => clearTimeout(t)
  }, [error, clearError])

  /**
   * Surface what everyone else just did.
   *
   * The table log already records it, but it was buried behind a button, so
   * rent being paid or a birthday being collected happened invisibly. New
   * entries pop up briefly instead.
   *
   * Own actions are skipped — you just did them — and the first view seeds the
   * marker so opening a game in progress does not replay its whole history.
   */
  useEffect(() => {
    const entries = view.log
    if (entries.length === 0) return
    const newest = entries[entries.length - 1].seq

    if (lastSeenSeq.current === null) {
      lastSeenSeq.current = newest
      return
    }
    if (newest <= lastSeenSeq.current) return

    const fresh = entries.filter((e) => e.seq > lastSeenSeq.current! && e.actor !== view.you.id)
    lastSeenSeq.current = newest
    if (fresh.length > 0) {
      setToasts((prev) => [...prev, ...fresh].slice(-3))
      play('notify')
    }
  }, [view.log, view.you.id])

  // Retire the oldest toast on a timer, so a burst drains rather than piles up.
  useEffect(() => {
    if (toasts.length === 0) return
    const t = setTimeout(() => setToasts((prev) => prev.slice(1)), 3600)
    return () => clearTimeout(t)
  }, [toasts])

  // localStorage is only readable in the browser, so seed after mount.
  useEffect(() => setQuiet(isMuted()), [])

  useEffect(() => {
    if (error) play('error')
  }, [error])

  useEffect(() => {
    if (view.phase === 'finished' && !announcedWin.current) {
      announcedWin.current = true
      play('win')
    }
  }, [view.phase])

  // A chime when the turn comes round to you, so a phone on the table is enough
  // to know it is your move.
  useEffect(() => {
    const mine = view.isYourTurn
    if (wasMyTurn.current === null) {
      wasMyTurn.current = mine
      return
    }
    if (mine && !wasMyTurn.current) play('turn')
    wasMyTurn.current = mine
  }, [view.isYourTurn])

  /** Every move the player makes gets the sound that fits it. */
  const submitWithSound = useCallback(
    (move: Move) => {
      play(soundForMove(move.type))
      return submit(move)
    },
    [submit],
  )

  // The deck reacts when cards come off it.
  const prevDeck = useRef<number | null>(null)
  const [deckPulse, setDeckPulse] = useState(false)
  useEffect(() => {
    const before = prevDeck.current
    prevDeck.current = view.deckCount
    if (before === null || view.deckCount >= before) return
    setDeckPulse(true)
    const t = setTimeout(() => setDeckPulse(false), 320)
    return () => clearTimeout(t)
  }, [view.deckCount])

  // Cards that arrived since the last view, so only those animate.
  const freshHand = useNewcomers(view.you.hand)
  const freshBoard = useNewcomers(view.you.board.flatMap((b) => b.cards))
  const freshDiscard = useNewcomers(view.discardTop ? [view.discardTop] : [])

  const zonesFor = useCallback((card: CardId) => dropZonesForView(view, card), [view])

  const playInto = useCallback(
    (card: CardId, group: GroupKey) => {
      const c = getCard(card)
      if (c.kind === 'action' && (c.action === 'house' || c.action === 'hotel')) {
        submitWithSound({ type: 'playBuilding', card, group })
      } else {
        submitWithSound({ type: 'playProperty', card, group })
      }
    },
    [submit],
  )

  const handleDrop = useCallback(
    (card: CardId, zone: DropZone) => {
      const c = getCard(card)

      if (zone === 'bank') {
        submitWithSound({ type: 'bank', card })
        return
      }

      if (zone === 'table') {
        // Actions with no target resolve straight away; the rest need a picker.
        if (c.kind === 'action' && c.action === 'passGo') submitWithSound({ type: 'passGo', card })
        else if (c.kind === 'action' && c.action === 'birthday') submitWithSound({ type: 'birthday', card })
        else setOpenCard(card)
        return
      }

      if (zone === 'board') {
        const r = resolveBoardDropView(view, card)
        if (!r) return
        if ('group' in r) playInto(card, r.group)
        else setChooseFor({ card, groups: r.ambiguous })
        return
      }

      playInto(card, zone.slice('group:'.length) as GroupKey)
    },
    [submit, view, playInto],
  )

  const { drag, startDrag } = useCardDrag({
    zonesFor,
    onDrop: handleDrop,
    onTap: (card) => setOpenCard(card),
  })

  // ---- finished ----------------------------------------------------------
  if (view.phase === 'finished') {
    return <WinScreen view={view} onNewGame={onNewGame} />
  }

  const me = view.you
  const current = view.currentPlayer

  // ---- pass-and-play gate -------------------------------------------------
  if (passAndPlay && handedTo !== me.id) {
    const why =
      view.pending?.type === 'payment'
        ? 'you owe money'
        : view.pending?.type === 'justSayNo'
          ? 'someone is attacking you'
          : view.pending?.type === 'discard'
            ? 'you must discard'
            : 'your turn'
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 p-8 text-center text-paper">
        <div className="text-5xl">📱</div>
        <h1 className="text-xl font-extrabold">Pass to {me.name}</h1>
        <p className="text-sm text-white/70">
          {me.name} — {why}.
        </p>
        <div className="w-full max-w-xs pt-2">
          <BigButton onClick={() => setHandedTo(me.id)}>I&apos;m {me.name}</BigButton>
        </div>
      </div>
    )
  }

  const canPlay = view.isYourTurn && view.hasDrawn && view.playsRemaining > 0
  const dragZones = drag ? zonesFor(drag.card) : null
  const needsNewSet = drag
    ? [...(dragZones ?? [])]
        .filter((z): z is `group:${GroupKey}` => z.startsWith('group:'))
        .map((z) => z.slice(6) as GroupKey)
        .filter((g) => !stackInView(me, g))
    : []

  // Something is expected of me right now, even if it is not my turn.
  const owesResponse =
    view.pending?.type === 'discard'
      ? view.pending.player === me.id
      : view.pending?.type === 'justSayNo'
        ? view.pending.respondent === me.id
        : view.pending?.debts.some(
            (d) =>
              !d.settled &&
              (d.debtor === me.id || (d.creditor === me.id && d.jsnChain.length % 2 === 1)),
          ) ?? false

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-wood-deep">
      <header className="relative z-10 flex shrink-0 items-center gap-2 px-3 py-2 text-xs text-paper">
        <div className="font-display text-[13px] font-extrabold tracking-tight">
          {view.isYourTurn ? 'Your turn' : `${nameInView(view, current)}'s turn`}
        </div>
        {view.isYourTurn && (
          <div className="numeral rounded-full bg-boxred px-2 py-0.5 text-[11px] font-bold text-paper">
            {view.playsRemaining} play{view.playsRemaining === 1 ? '' : 's'}
          </div>
        )}
        <div className="ml-auto flex items-center gap-1.5 text-paper/75">
          {connection && connection !== 'live' && (
            <span
              className="rounded-full px-2 py-0.5 font-bold"
              style={{
                background: connection === 'offline' ? 'var(--color-boxred)' : 'rgba(0,0,0,.3)',
                color: 'var(--color-paper)',
              }}
            >
              {connection === 'offline' ? 'offline' : 'syncing'}
            </span>
          )}
          <span className="numeral text-[11px] font-bold">{view.deckCount} left</span>
          <button
            type="button"
            onClick={() => {
              const next = !quiet
              setMuted(next)
              setQuiet(next)
              if (!next) play('tap')
            }}
            aria-label={quiet ? 'Unmute sounds' : 'Mute sounds'}
            className="grid h-5 w-5 place-items-center rounded-full bg-black/30 text-[10px]"
          >
            {quiet ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            onClick={() => setTeaching(true)}
            aria-label="How to play"
            className="grid h-5 w-5 place-items-center rounded-full bg-black/30 font-bold"
          >
            ?
          </button>
          <button
            type="button"
            onClick={() => setShowLog(true)}
            className="rounded-full bg-black/30 px-2 py-0.5 font-bold"
          >
            log
          </button>
        </div>
      </header>

      {/* The cloth. Everything on the table happens here. */}
      <div className="cloth relative flex min-h-0 flex-1 flex-col text-ink">
        {toasts.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-40 flex flex-col items-center gap-1 px-3">
            {toasts.map((t) => (
              <div
                key={t.seq}
                className="pop-in max-w-full truncate rounded-full bg-ink px-3 py-1.5 text-[11px] font-bold text-paper shadow-lg"
              >
                {t.message}
              </div>
            ))}
          </div>
        )}

        {onSay && messages && <ChatFeed view={view} messages={messages} />}

        <div
          className="flex min-h-0 flex-1 flex-col overflow-y-auto"
          style={{
            // Fades the last few pixels so content running under the rail reads
            // as "there is more below", not as a hard clip.
            maskImage: 'linear-gradient(to bottom, #000 calc(100% - 18px), transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, #000 calc(100% - 18px), transparent 100%)',
          }}
        >
          {/* Rivals */}
          <section className="mt-2 shrink-0 space-y-1.5 px-3">
            {view.opponents.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  if (aiming && onSay) {
                    void onSay('throw', aiming, p.id)
                    setAiming(null)
                    return
                  }
                  setInspecting(p.id)
                }}
                className={`seat w-full p-2.5 text-left transition active:brightness-95 ${
                  p.id === current ? 'seat-active' : ''
                } ${hitSeat === p.id ? 'splat' : ''} ${
                  aiming ? 'ring-2 ring-[color:var(--color-boxred)]' : ''
                }`}
              >
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="font-display text-[13px] font-extrabold">{p.name}</span>
                  {p.id === current && (
                    <span
                      className="eyebrow rounded-full bg-boxred px-1.5 py-px"
                      style={{ color: 'var(--color-paper)' }}
                    >
                      playing
                    </span>
                  )}
                  {!p.connected && (
                    <span className="eyebrow rounded-full bg-ink/12 px-1.5 py-px">away</span>
                  )}
                  <span className="numeral ml-auto text-[11px] text-ink-soft">
                    {p.completedSets}/{SETS_TO_WIN} sets · {p.handCount} held
                  </span>
                </div>
                <BoardStrip board={p.board} />
                {/*
                  A rival's bank is face up in the physical game, and WHICH cards
                  they hold matters: five $1M is a very different target from one
                  $5M when you are choosing what to charge them.
                */}
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="eyebrow shrink-0">bank</span>
                  {p.bank.length === 0 ? (
                    <span className="text-[10px] text-ink-soft/70">empty</span>
                  ) : (
                    <>
                      <span className="numeral shrink-0 text-[11px] font-extrabold text-redink">
                        ${p.bankTotal}M
                      </span>
                      <span className="flex min-w-0 flex-wrap gap-1">
                        {p.bank.map((c) => (
                          <MoneyChip key={c} card={c} />
                        ))}
                      </span>
                    </>
                  )}
                  <span className="eyebrow ml-auto shrink-0">tap ›</span>
                </div>
              </button>
            ))}
          </section>

          {/* Deck and discard, and where aimed action cards land. */}
          <DropArea
            zone="table"
            drag={drag}
            zones={dragZones}
            className="flex shrink-0 items-center justify-center py-3"
            hint="Play action card"
          >
            <div className="dealer-spot flex items-center gap-5 px-8 py-4">
              <div className="flex flex-col items-center gap-1">
                <span className={deckPulse ? 'deck-pulse block' : 'block'}>
                  <CardBack size="md" label={String(view.deckCount)} />
                </span>
                <span className="eyebrow">deck</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                {view.discardTop ? (
                  <span style={{ transform: 'rotate(-4deg)', display: 'block' }}>
                    <CardFace
                      card={view.discardTop}
                      size="md"
                      enter={freshDiscard.has(view.discardTop) ? { how: 'flip' } : null}
                      onClick={() => setDetail(view.discardTop!)}
                    />
                  </span>
                ) : (
                  <div
                    className="grid place-items-center"
                    style={{
                      width: 78,
                      height: 114,
                      borderRadius: 'var(--r-card)',
                      border: '1.5px dashed rgba(26,29,35,.22)',
                    }}
                  >
                    <span className="eyebrow">empty</span>
                  </div>
                )}
                <span className="eyebrow">discard {view.discardCount}</span>
              </div>
            </div>
          </DropArea>

          {/* Your side of the table */}
          <section className="shrink-0 px-3 pb-5">
            <div className="mb-1.5 flex items-baseline gap-2">
              <span className="eyebrow">Your board</span>
              <span className="numeral text-[11px] font-bold text-ink-soft">
                {me.completedSets}/{SETS_TO_WIN} sets
              </span>
              <span className="numeral ml-auto text-[11px] font-extrabold text-redink">
                ${me.bankTotal}M banked
              </span>
            </div>

            <DropArea
              zone="board"
              drag={drag}
              zones={dragZones}
              className="space-y-1.5"
              hint="Drop on your board"
            >
              {me.board.length === 0 && needsNewSet.length === 0 && (
                <p className="seat px-3 py-4 text-center text-xs text-ink-soft">
                  No property yet. Drag a card up here, or tap it for options.
                </p>
              )}
              {me.board.map((st) => (
                <MyStack
                  key={st.group}
                  stack={st}
                  drag={drag}
                  zones={dragZones}
                  onWild={(id) => setWildCard(id)}
                  onInspect={(id) => setDetail(id)}
                  fresh={freshBoard}
                />
              ))}
              {needsNewSet.map((g) => (
                <DropArea
                  key={g}
                  zone={groupZone(g)}
                  drag={drag}
                  zones={dragZones}
                  className="px-3 py-3"
                  style={{
                    border: `1.5px dashed ${GROUP_THEME[g].hex}`,
                    background: 'rgba(255,255,255,.4)',
                  }}
                >
                  <span className="text-[11px] font-bold" style={{ color: GROUP_THEME[g].hex }}>
                    + start {GROUP_THEME[g].label}
                  </span>
                </DropArea>
              ))}
            </DropArea>

            <DropArea
              zone="bank"
              drag={drag}
              zones={dragZones}
              className="seat mt-2 p-2"
              hint="Bank for cash"
            >
              <div className="eyebrow mb-1">Bank</div>
              {me.bank.length > 0 ? (
                <div className="rail-scroll">
                  {me.bank.map((c) => (
                    <CardFace key={c} card={c} size="sm" onClick={() => setDetail(c)} />
                  ))}
                </div>
              ) : (
                <p className="py-2 text-center text-[11px] text-ink-soft">
                  Empty — drop a card here to bank its value.
                </p>
              )}
            </DropArea>
          </section>
        </div>
      </div>

      {/* The rail: the near edge of the table, where your hand rests. */}
      <div
        className="rail shrink-0 pt-2"
        style={{ paddingBottom: 'calc(10px + var(--safe-b))' }}
      >
        {onSay && (
          <div className="px-3 pb-2">
            <ChatBar
              onSend={onSay}
              aiming={aiming}
              onAim={setAiming}
              onOpenHistory={() => {
                setTalking(true)
                seenMessages.current = messages?.length ?? 0
              }}
            />
          </div>
        )}

        {error && (
          <div className="pop-in mx-3 mb-2 rounded-xl bg-boxred px-3 py-2 text-center text-xs font-bold text-paper">
            {error}
          </div>
        )}

        <div className="px-3 pb-2">
          {view.isYourTurn && !view.hasDrawn ? (
            <BigButton onClick={() => submitWithSound({ type: 'draw' })}>
              Draw {me.hand.length === 0 ? 5 : 2} cards
            </BigButton>
          ) : view.isYourTurn ? (
            // Once the plays are gone, ending the turn is the ONLY thing left,
            // so it becomes the bright primary action rather than a dim one.
            <BigButton
              tone={view.playsRemaining === 0 ? 'gold' : 'rail'}
              onClick={() => submitWithSound({ type: 'endTurn' })}
            >
              {view.playsRemaining === 0
                ? 'End turn →'
                : `End turn (${view.playsRemaining} play${view.playsRemaining === 1 ? '' : 's'} left)`}
            </BigButton>
          ) : (
            <div
              className="px-4 py-3 text-center text-xs font-bold text-paper/60"
              style={{ borderRadius: 'var(--r-tile)', background: 'rgba(0,0,0,.3)' }}
            >
              {owesResponse
                ? 'Waiting on you below'
                : waitingOnBot
                  ? `${nameInView(view, current)} is thinking…`
                  : `Waiting for ${nameInView(view, current)}…`}
            </div>
          )}
        </div>

        <div className="rail-scroll px-3 pt-1">
          {me.hand.map((c) => (
            <div
              key={c}
              onPointerDown={canPlay ? startDrag(c) : undefined}
              style={{
                // Horizontal gestures scroll the rail; vertical ones drag the card.
                touchAction: 'pan-x',
                // Holding a card now means "pick it up", so iOS must not answer
                // the same gesture with its copy/share callout.
                WebkitTouchCallout: 'none',
                WebkitUserSelect: 'none',
                userSelect: 'none',
              }}
            >
              <CardFace
                card={c}
                size="md"
                dimmed={!canPlay}
                dragging={drag?.card === c}
                enter={freshHand.has(c) ? { how: 'deal', delay: [...freshHand].indexOf(c) * 90 } : null}
                onClick={canPlay ? () => setOpenCard(c) : undefined}
              />
            </div>
          ))}
          {me.hand.length === 0 && (
            <span className="py-6 text-xs text-paper/60">Hand empty — you draw 5 next turn.</span>
          )}
        </div>
      </div>

      {drag && (
        <div
          className="pointer-events-none fixed z-[60]"
          style={{ left: drag.x, top: drag.y, transform: 'translate(-50%, -60%) rotate(-3deg) scale(1.08)' }}
        >
          <CardFace card={drag.card} size="md" dragging />
        </div>
      )}

      {view.pending && <PendingPanel view={view} submit={submitWithSound} />}

      {openCard && !view.pending && (
        <ActionSheet view={view} card={openCard} onClose={() => setOpenCard(null)} submit={submitWithSound} />
      )}

      {chooseFor && (
        <Sheet title="Which group?" subtitle="This wild can join either." onClose={() => setChooseFor(null)}>
          {chooseFor.groups.map((g) => (
            <Row
              key={g}
              label={GROUP_THEME[g].label}
              hint={`${stackInView(me, g)?.cards.length ?? 0}/${GROUPS[g].setSize}`}
              onClick={() => {
                playInto(chooseFor.card, g)
                setChooseFor(null)
              }}
            />
          ))}
        </Sheet>
      )}

      {wildCard && (
        <WildMover view={view} card={wildCard} submit={submitWithSound} onClose={() => setWildCard(null)} />
      )}

      {inspecting && (
        <TableauSheet
          view={view}
          playerId={inspecting}
          onClose={() => setInspecting(null)}
          onInspectCard={(c) => setDetail(c)}
        />
      )}

      {detail && <CardDetail card={detail} view={view} onClose={() => setDetail(null)} />}

      {onSay && messages && (
        <ThrowOverlay
          view={view}
          messages={messages}
          onHit={(target) => {
            setHitSeat(target)
            setTimeout(() => setHitSeat(null), 460)
          }}
        />
      )}

      {talking && onSay && (
        <TableTalk
          view={view}
          messages={messages ?? []}
          onSend={onSay}
          onClose={() => setTalking(false)}
        />
      )}

      {teaching && <HowToPlay onClose={() => setTeaching(false)} />}

      {showLog && (
        <Sheet title="Table log" onClose={() => setShowLog(false)}>
          <div className="space-y-1 text-xs text-white/80">
            {[...view.log]
              .reverse()
              .slice(0, 40)
              .map((e) => (
                <p key={e.seq} className="rounded bg-white/5 px-2 py-1">
                  {e.message}
                </p>
              ))}
            {view.log.length === 0 && <p className="text-white/50">Nothing yet.</p>}
          </div>
        </Sheet>
      )}
    </div>
  )
}

function DropArea({
  zone,
  drag,
  zones,
  className,
  style,
  hint,
  children,
}: {
  zone: DropZone
  drag: { over: DropZone | null } | null
  zones: Set<DropZone> | null
  className?: string
  style?: React.CSSProperties
  hint?: string
  children: React.ReactNode
}) {
  const eligible = Boolean(drag && zones?.has(zone))
  const over = eligible && drag?.over === zone

  return (
    <div
      data-drop={zone}
      className={`relative transition-[outline-color,background-color] ${className ?? ''}`}
      style={{
        ...style,
        outline: eligible ? `2px ${over ? 'solid' : 'dashed'} var(--color-boxred)` : undefined,
        outlineOffset: eligible ? 2 : undefined,
        borderRadius: style?.borderRadius ?? 12,
        background: over ? 'rgba(212,38,44,.12)' : style?.background,
      }}
    >
      {children}
      {over && hint && (
        <span className="pointer-events-none absolute right-2 top-1 rounded bg-boxred px-1.5 py-0.5 text-[10px] font-extrabold text-paper">
          {hint}
        </span>
      )}
    </div>
  )
}

function BoardStrip({ board }: { board: PublicStack[] }) {
  if (board.length === 0) return <p className="text-[10px] text-ink-soft">no property</p>
  return (
    <div className="flex flex-wrap gap-1">
      {board.map((s) => {
        const t = GROUP_THEME[s.group]
        return (
          <span
            key={s.group}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold"
            style={{
              background: t.hex,
              color: readableOn(t.hex),
              outline: s.complete ? '2px solid var(--color-boxred)' : undefined,
            }}
          >
            {t.glyph} {s.cards.length}/{GROUPS[s.group].setSize}
            {s.house && ' ⌂'}
            {s.hotel && ' 🏨'}
          </span>
        )
      })}
    </div>
  )
}

function MyStack({
  stack,
  drag,
  zones,
  onWild,
  onInspect,
  fresh,
}: {
  stack: PublicStack
  drag: { over: DropZone | null } | null
  zones: Set<DropZone> | null
  onWild: (id: CardId) => void
  onInspect: (id: CardId) => void
  fresh: Set<string>
}) {
  const t = GROUP_THEME[stack.group]
  return (
    <DropArea
      zone={groupZone(stack.group)}
      drag={drag}
      zones={zones}
      className={`seat p-2 ${stack.complete ? 'seat-active' : ''}`}
      hint={`Add to ${t.label}`}
    >
      <div className="mb-1 flex items-center gap-2 text-[10px]">
        <span
          className="rounded px-1.5 py-0.5 font-bold"
          style={{ background: t.hex, color: readableOn(t.hex) }}
        >
          {t.glyph} {t.label}
        </span>
        <span className="numeral text-ink-soft">
          {stack.cards.length}/{GROUPS[stack.group].setSize}
        </span>
        <span className="numeral ml-auto font-bold text-ink-soft">rent ${stack.rent}M</span>
      </div>
      <div className="rail-scroll">
        {stack.cards.map((id) => {
          const c = getCard(id)
          const movable = c.kind === 'wild' && !stack.complete
          return (
            <CardFace
              key={id}
              card={id}
              size="sm"
              badge={movable ? 'move' : undefined}
              enter={fresh.has(id) ? { how: 'land' } : null}
              onClick={movable ? () => onWild(id) : () => onInspect(id)}
            />
          )
        })}
        {stack.house && <CardFace card={stack.house} size="sm" onClick={() => onInspect(stack.house!)} />}
        {stack.hotel && <CardFace card={stack.hotel} size="sm" onClick={() => onInspect(stack.hotel!)} />}
      </div>
    </DropArea>
  )
}

function WildMover({
  view,
  card,
  submit,
  onClose,
}: {
  view: PlayerView
  card: CardId
  submit: (move: Move) => boolean | void | Promise<void>
  onClose: () => void
}) {
  const c = getCard(card)
  if (c.kind !== 'wild') return null
  const me = view.you
  const targets: GroupKey[] = c.groups.filter((g) => {
    if (c.isMultiWild && !stackInView(me, g)) return false
    const s = stackInView(me, g)
    return !(s && s.cards.includes(card))
  })

  return (
    <Sheet title="Move this wild" subtitle="Free — does not use a play." onClose={onClose}>
      {targets.length === 0 && <p className="py-6 text-center text-sm text-white/60">Nowhere else it can go.</p>}
      {targets.map((g) => (
        <Row
          key={g}
          label={GROUP_THEME[g].label}
          hint={`${stackInView(me, g)?.cards.length ?? 0}/${GROUPS[g].setSize}`}
          onClick={() => {
            submit({ type: 'moveWild', card, toGroup: g })
            onClose()
          }}
        />
      ))}
    </Sheet>
  )
}

/**
 * One banked card, small enough that a whole bank fits on one line.
 *
 * The denomination is what matters tactically — five $1M and one $5M are the
 * same total but very different targets — so the value is always shown, tinted
 * the way the printed money cards are.
 */
function MoneyChip({ card }: { card: CardId }) {
  const c = getCard(card)
  const isMoney = c.kind === 'money'
  return (
    <span
      className="grid h-4 min-w-4 place-items-center rounded px-1 text-[9px] font-extrabold"
      style={{
        // The non-money variant was white on a translucent white wash — fine on
        // the old dark felt, invisible on the pale seats these chips now sit on.
        background: isMoney ? moneyTint(c.bankValue) : 'rgba(26,29,35,.10)',
        color: '#14181f',
        // A dashed edge marks an action card banked for its value, so the bank
        // is not mistaken for pure cash.
        border: isMoney ? '1px solid rgba(0,0,0,.25)' : '1px dashed rgba(26,29,35,.55)',
      }}
      title={isMoney ? `$${c.bankValue}M` : `action card banked for $${c.bankValue}M`}
    >
      {c.bankValue}
    </span>
  )
}

/**
 * A rival's whole tableau, at card size.
 *
 * Everything here is public in the physical game: property on the table and
 * money in the bank are face up. Only the hand and the deck are secret, and the
 * sheet says so explicitly rather than leaving the player to wonder.
 */
function TableauSheet({
  view,
  playerId,
  onClose,
  onInspectCard,
}: {
  view: PlayerView
  playerId: PlayerId
  onClose: () => void
  onInspectCard: (card: CardId) => void
}) {
  const seat = seatById(view, playerId)
  if (!seat) return null
  const isMe = seat.id === view.you.id

  return (
    <Sheet
      title={isMe ? 'Your table' : `${seat.name}'s table`}
      subtitle={`${seat.completedSets}/${SETS_TO_WIN} sets · $${seat.bankTotal}M banked · ${seat.handCount} cards in hand`}
      onClose={onClose}
    >
      <div className="space-y-3">
        <section>
          <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-white/50">
            Property
          </h3>
          {seat.board.length === 0 ? (
            <p className="rounded-xl bg-white/5 px-3 py-3 text-center text-xs text-white/45">
              No property on the table.
            </p>
          ) : (
            <div className="space-y-1.5">
              {seat.board.map((stack) => {
                const t = GROUP_THEME[stack.group]
                return (
                  <div
                    key={stack.group}
                    className="rounded-xl p-2"
                    style={{
                      background: 'rgba(255,255,255,.05)',
                      outline: stack.complete ? '2px solid #e8b23a' : undefined,
                    }}
                  >
                    <div className="mb-1 flex items-center gap-2 text-[10px]">
                      <span
                        className="rounded px-1.5 py-0.5 font-bold"
                        style={{ background: t.hex, color: readableOn(t.hex) }}
                      >
                        {t.glyph} {t.label}
                      </span>
                      <span className="text-white/70">
                        {stack.cards.length}/{GROUPS[stack.group].setSize}
                      </span>
                      {stack.complete && (
                        <span className="rounded bg-[#e8b23a] px-1 font-extrabold text-[#14181f]">
                          full set
                        </span>
                      )}
                      <span className="ml-auto shrink-0 whitespace-nowrap font-bold text-white/70">
                        rent ${stack.rent}M
                      </span>
                    </div>
                    <div className="rail-scroll">
                      {stack.cards.map((id) => (
                        <CardFace key={id} card={id} size="sm" onClick={() => onInspectCard(id)} />
                      ))}
                      {stack.house && (
                        <CardFace card={stack.house} size="sm" onClick={() => onInspectCard(stack.house!)} />
                      )}
                      {stack.hotel && (
                        <CardFace card={stack.hotel} size="sm" onClick={() => onInspectCard(stack.hotel!)} />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section>
          <h3 className="mb-1.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-white/50">
            Bank
            <span className="text-[#e8b23a]">${seat.bankTotal}M</span>
          </h3>
          {seat.bank.length === 0 ? (
            <p className="rounded-xl bg-white/5 px-3 py-3 text-center text-xs text-white/45">
              Bank is empty — they cannot pay a debt with cash.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {seat.bank.map((id) => (
                <CardFace key={id} card={id} size="sm" onClick={() => onInspectCard(id)} />
              ))}
            </div>
          )}
        </section>

        <p className="rounded-xl bg-black/25 px-3 py-2 text-[11px] leading-relaxed text-white/50">
          {seat.handCount} card{seat.handCount === 1 ? '' : 's'} in hand
          {isMe ? '' : ' — hidden, as in the real game'}. Property and bank are always face up.
          A <span className="font-bold text-[#e8b23a]">full set</span> cannot be broken up by Sly Deal
          or Forced Deal — only a Deal Breaker takes it.
        </p>
      </div>
    </Sheet>
  )
}
