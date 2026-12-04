'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useGame } from '@/store/game'
import { GameTable } from '@/components/GameTable'
import { HowToPlay } from '@/components/HowToPlay'
import { TutorialCoach } from '@/components/TutorialCoach'
import { BigButton } from '@/components/Sheet'
import { MAX_PLAYERS, MIN_PLAYERS } from '@/game/state'
import { SETS_TO_WIN } from '@/game/deck'
import { CODE_LENGTH, normaliseCode } from '@/server/codes'
import type { BotSkill } from '@/game/bot'

type Mode = 'choose' | 'online' | 'local' | 'solo'

export default function Home() {
  const router = useRouter()
  const {
    view,
    startPassAndPlay,
    startSolo,
    startTutorial,
    endTutorial,
    tutorial,
    submit,
    error,
    clearError,
    reset,
    botThinking,
    humanId,
  } = useGame()
  const [mode, setMode] = useState<Mode>('choose')
  const [teaching, setTeaching] = useState(false)

  // A local game in progress takes over the whole screen.
  if (view)
    return (
      <>
        {tutorial && <TutorialCoach view={view} onFinish={endTutorial} />}
        <GameTable
          view={view}
          submit={submit}
          error={error}
          clearError={clearError}
        // Against bots the screen is always yours, so there is nothing to hide.
          passAndPlay={humanId === null}
          waitingOnBot={botThinking}
          onNewGame={reset}
        />
      </>
    )

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6 text-paper">
      <header className="pt-8 text-center">
        <h1 className="text-3xl font-extrabold tracking-tight">Deal Cards</h1>
        <p className="mt-2 text-sm text-white/70">
          Collect {SETS_TO_WIN} complete property sets before anyone else. Draw two, play three, watch
          your back.
        </p>
      </header>

      {mode === 'choose' && (
        <div className="mt-4 space-y-3">
          <BigButton onClick={() => setMode('online')}>Play with friends</BigButton>
          <BigButton tone="plain" onClick={() => setMode('solo')}>
            Play against bots
          </BigButton>
          <BigButton tone="plain" onClick={() => setMode('local')}>
            Pass and play on one phone
          </BigButton>
          <BigButton tone="plain" onClick={() => startTutorial('You')}>
            Never played? Learn by playing
          </BigButton>
          <button
            type="button"
            onClick={() => setTeaching(true)}
            className="w-full rounded-xl border border-white/20 px-4 py-3 text-sm font-extrabold text-white/80 active:bg-white/10"
          >
            Or just read the rules
          </button>
          <p className="pt-2 text-center text-[11px] leading-relaxed text-white/50">
            Online: everyone plays on their own phone and only ever sees their own hand.
          </p>
        </div>
      )}

      {mode === 'online' && <OnlineSetup onBack={() => setMode('choose')} router={router} />}

      {mode === 'solo' && <SoloSetup onBack={() => setMode('choose')} onStart={startSolo} />}

      {mode === 'local' && (
        <LocalSetup onBack={() => setMode('choose')} onStart={startPassAndPlay} />
      )}

      {teaching && <HowToPlay onClose={() => setTeaching(false)} />}
    </main>
  )
}

/**
 * Online setup, staged.
 *
 * The name used to sit above "Create a room", which read as if it belonged to
 * creating — so people joining by code did not realise it applied to them and
 * ended up as "Player 2". Now the path is chosen first and the name is asked
 * inside it, which also matches the invite-link screen.
 */
function OnlineSetup({
  onBack,
  router,
}: {
  onBack: () => void
  router: ReturnType<typeof useRouter>
}) {
  const [stage, setStage] = useState<'pick' | 'create' | 'join'>('pick')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const createRoom = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body?.error?.message ?? 'Could not create a room.')
      router.push(`/r/${body.code}`)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong.')
      setBusy(false)
    }
  }

  const joinRoom = async () => {
    const clean = normaliseCode(code)
    if (!clean) {
      setProblem(`Room codes are ${CODE_LENGTH} characters. Check for typos.`)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      const res = await fetch(`/api/rooms/${clean}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body?.error?.message ?? 'Could not join that room.')
      router.push(`/r/${clean}`)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong.')
      setBusy(false)
    }
  }

  const nameField = (
    <div>
      <label className="mb-2 block text-xs font-bold text-white/70">What should we call you?</label>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={14}
        autoFocus
        placeholder="Your name"
        className="w-full rounded-xl bg-white/12 px-3 py-3 text-sm font-bold text-white outline-none placeholder:text-white/40 focus:bg-white/18"
      />
      <p className="mt-2 text-[11px] text-white/45">
        This is how the others will see you. You can change it before the deal.
      </p>
    </div>
  )

  const backRow = (to: () => void) => (
    <button type="button" onClick={to} className="w-full py-2 text-xs font-bold text-white/50">
      ← back
    </button>
  )

  const problemRow = problem ? (
    <p className="rounded-xl bg-[#f0453a] px-3 py-2 text-center text-xs font-bold">{problem}</p>
  ) : null

  if (stage === 'pick') {
    return (
      <div className="space-y-3">
        <BigButton onClick={() => setStage('create')}>Create a room</BigButton>
        <BigButton tone="plain" onClick={() => setStage('join')}>
          Join with a code
        </BigButton>
        <p className="pt-2 text-center text-[11px] leading-relaxed text-white/50">
          One person creates a room and shares the 4-letter code. Everyone else joins with it.
        </p>
        {backRow(onBack)}
      </div>
    )
  }

  if (stage === 'create') {
    return (
      <div className="space-y-5">
        {nameField}
        <BigButton onClick={createRoom} disabled={busy}>
          {busy ? 'Creating…' : 'Create the room'}
        </BigButton>
        {problemRow}
        {backRow(() => {
          setProblem(null)
          setStage('pick')
        })}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <label className="mb-2 block text-xs font-bold text-white/70">Room code</label>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          maxLength={6}
          autoFocus
          placeholder="CODE"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          className="w-full rounded-xl bg-white/12 px-3 py-4 text-center text-2xl font-extrabold tracking-[0.3em] text-white outline-none placeholder:text-white/25 focus:bg-white/18"
        />
      </div>
      {nameField}
      <BigButton onClick={joinRoom} disabled={busy}>
        {busy ? 'Joining…' : 'Join the room'}
      </BigButton>
      {problemRow}
      {backRow(() => {
        setProblem(null)
        setStage('pick')
      })}
    </div>
  )
}

function SoloSetup({
  onBack,
  onStart,
}: {
  onBack: () => void
  onStart: (yourName: string, botCount: number, skill: BotSkill) => void
}) {
  const [name, setName] = useState('')
  const [bots, setBots] = useState(2)
  const [skill, setSkill] = useState<BotSkill>('normal')

  return (
    <div className="space-y-5">
      <div>
        <label className="mb-2 block text-xs font-bold text-white/70">What should we call you?</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={14}
          autoFocus
          placeholder="Your name"
          className="w-full rounded-xl bg-white/12 px-3 py-3 text-sm font-bold text-white outline-none placeholder:text-white/40 focus:bg-white/18"
        />
      </div>

      <div>
        <label className="mb-2 block text-xs font-bold text-white/70">How many bots?</label>
        <div className="flex gap-2">
          {[1, 2, 3, 4].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setBots(n)}
              className={`flex-1 rounded-xl py-3 text-sm font-extrabold transition ${
                bots === n ? 'bg-[#e8b23a] text-[#14181f]' : 'bg-white/12 text-white'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="mb-2 block text-xs font-bold text-white/70">How sharp?</label>
        <div className="flex gap-2">
          {(
            [
              ['easy', 'Easy going'],
              ['normal', 'Plays to win'],
            ] as Array<[BotSkill, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSkill(k)}
              className={`flex-1 rounded-xl py-3 text-sm font-extrabold transition ${
                skill === k ? 'bg-[#e8b23a] text-[#14181f]' : 'bg-white/12 text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <BigButton onClick={() => onStart(name, bots, skill)}>Deal me in</BigButton>
      <p className="text-center text-[11px] leading-relaxed text-white/50">
        Bots decide from the same redacted view you get — they cannot see your hand.
      </p>
      <button type="button" onClick={onBack} className="w-full py-2 text-xs font-bold text-white/50">
        ← back
      </button>
    </div>
  )
}

function LocalSetup({ onBack, onStart }: { onBack: () => void; onStart: (names: string[]) => void }) {
  const [names, setNames] = useState<string[]>(['Player 1', 'Player 2'])

  const setCount = (n: number) => {
    setNames((prev) => {
      const next = [...prev]
      while (next.length < n) next.push(`Player ${next.length + 1}`)
      return next.slice(0, n)
    })
  }

  return (
    <div className="space-y-5">
      <div>
        <label className="mb-2 block text-xs font-bold text-white/70">Players</label>
        <div className="flex gap-2">
          {Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setCount(n)}
              className={`flex-1 rounded-xl py-3 text-sm font-extrabold transition ${
                names.length === n ? 'bg-[#ffc53d] text-[#14181f]' : 'bg-white/12 text-white'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <label className="block text-xs font-bold text-white/70">Names</label>
        {names.map((name, i) => (
          <input
            key={i}
            value={name}
            onChange={(e) => setNames((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
            maxLength={14}
            className="w-full rounded-xl bg-white/12 px-3 py-3 text-sm font-bold text-white outline-none focus:bg-white/18"
            placeholder={`Player ${i + 1}`}
          />
        ))}
      </div>

      <BigButton onClick={() => onStart(names)}>Start game</BigButton>
      <p className="text-center text-[11px] leading-relaxed text-white/50">
        The screen hides each hand until its owner confirms, so you can share one phone without
        peeking.
      </p>
      <button type="button" onClick={onBack} className="w-full py-2 text-xs font-bold text-white/50">
        ← back
      </button>
    </div>
  )
}
