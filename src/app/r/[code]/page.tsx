'use client'

/**
 * A room: join screen, then lobby, then the table.
 *
 * The client holds nothing but the redacted snapshot the server hands it, so
 * there is no local game state to drift or be tampered with.
 */
import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useOnline } from '@/store/online'
import { GameTable } from '@/components/GameTable'
import { BigButton } from '@/components/Sheet'
import { normaliseCode } from '@/server/codes'
import { SETS_TO_WIN } from '@/game/deck'

export default function RoomPage() {
  const params = useParams<{ code: string }>()
  const router = useRouter()
  const code = normaliseCode(String(params.code ?? ''))
  const {
    payload,
    loading,
    error,
    connection,
    needsJoin,
    connect,
    disconnect,
    join,
    start,
    submit,
    say,
    clearError,
  } = useOnline()

  useEffect(() => {
    if (!code) return
    connect(code)
    return () => disconnect()
  }, [code, connect, disconnect])

  if (!code) {
    return (
      <Centered>
        <p className="text-sm text-white/70">That room code is not valid.</p>
        <BigButton onClick={() => router.push('/')}>Back to start</BigButton>
      </Centered>
    )
  }

  if (loading) {
    return (
      <Centered>
        <div className="text-4xl">🃏</div>
        <p className="text-sm text-white/70">Opening room {code}…</p>
      </Centered>
    )
  }

  // Following an invite link: the room exists, we just have no seat in it yet.
  if (needsJoin) {
    return <JoinScreen code={code} error={error} onJoin={join} onBack={() => router.push('/')} />
  }

  if (!payload) {
    return (
      <Centered>
        <p className="text-sm font-bold text-white/80">{error ?? 'Could not reach that room.'}</p>
        <BigButton onClick={() => router.push('/')}>Back to start</BigButton>
      </Centered>
    )
  }

  if (payload.view) {
    return (
      <GameTable
        view={payload.view}
        submit={submit}
        error={error}
        clearError={clearError}
        connection={connection}
        messages={payload.messages}
        onSay={say}
        onNewGame={() => router.push('/')}
      />
    )
  }

  return (
    <LobbyScreen
      code={code}
      lobby={payload.lobby}
      error={error}
      connection={connection}
      onRename={join}
      onStart={start}
      onLeave={() => router.push('/')}
    />
  )
}

/** Shown to anyone who opens an invite link without a seat. */
function JoinScreen({
  code,
  error,
  onJoin,
  onBack,
}: {
  code: string
  error: string | null
  onJoin: (name: string) => Promise<boolean>
  onBack: () => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const go = async () => {
    setBusy(true)
    const ok = await onJoin(name)
    if (!ok) setBusy(false)
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 p-6 text-paper">
      <header className="pt-10 text-center">
        <p className="text-xs font-bold uppercase tracking-widest text-white/50">Joining room</p>
        <p className="mt-1 text-5xl font-extrabold tracking-[0.15em]">{code}</p>
      </header>

      <div>
        <label className="mb-2 block text-xs font-bold text-white/70">What should we call you?</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !busy) void go()
          }}
          maxLength={14}
          autoFocus
          placeholder="Your name"
          className="w-full rounded-xl bg-white/12 px-3 py-3 text-sm font-bold text-white outline-none placeholder:text-white/40 focus:bg-white/18"
        />
        <p className="mt-2 text-[11px] text-white/45">
          You can change this any time before the cards are dealt.
        </p>
      </div>

      {error && (
        <p className="rounded-xl bg-[#f0453a] px-3 py-2 text-center text-xs font-bold">{error}</p>
      )}

      <div className="mt-auto space-y-3">
        <BigButton onClick={go} disabled={busy}>
          {busy ? 'Joining…' : 'Join this room'}
        </BigButton>
        <button type="button" onClick={onBack} className="w-full py-2 text-xs font-bold text-white/50">
          ← back
        </button>
      </div>
    </main>
  )
}

function LobbyScreen({
  code,
  lobby,
  error,
  connection,
  onRename,
  onStart,
  onLeave,
}: {
  code: string
  lobby: NonNullable<ReturnType<typeof useOnline.getState>['payload']>['lobby']
  error: string | null
  connection: string
  onRename: (name: string) => Promise<boolean>
  onStart: () => void
  onLeave: () => void
}) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const isHost = lobby.hostId === lobby.youId
  const enough = lobby.players.length >= lobby.minPlayers
  const you = lobby.players.find((p) => p.id === lobby.youId)

  const copy = async (what: 'code' | 'link') => {
    const text = what === 'code' ? code : `${window.location.origin}/r/${code}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(null), 1800)
    } catch {
      // Clipboard can be blocked; the code is on screen to read out anyway.
      setCopied(null)
    }
  }

  const saveName = async () => {
    const ok = await onRename(draft)
    if (ok) setEditing(false)
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 p-6 text-paper">
      <header className="pt-6 text-center">
        <p className="text-xs font-bold uppercase tracking-widest text-white/50">Room code</p>
        <button
          type="button"
          onClick={() => copy('code')}
          className="mt-1 text-5xl font-extrabold tracking-[0.15em] active:opacity-70"
        >
          {code}
        </button>
        <p className="mt-2 text-xs text-white/60">
          {copied === 'code' ? 'Code copied!' : 'Tap the code to copy it'}
        </p>
      </header>

      <button
        type="button"
        onClick={() => copy('link')}
        className="rounded-xl bg-white/10 px-4 py-3 text-xs font-bold text-white active:bg-white/16"
      >
        {copied === 'link' ? 'Link copied!' : 'Copy invite link'}
      </button>

      <section>
        <div className="mb-2 flex items-center text-xs font-bold text-white/70">
          <span>
            Players {lobby.players.length}/{lobby.maxPlayers}
          </span>
          {connection !== 'live' && <span className="ml-auto text-white/40">{connection}…</span>}
        </div>
        <ul className="space-y-1.5">
          {lobby.players.map((p) => (
            <li
              key={p.id}
              className="flex items-center gap-2 rounded-xl bg-black/20 px-3 py-3 text-sm font-bold"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: p.connected ? '#2FBF71' : '#8b8f96' }}
              />
              <span>{p.name}</span>
              {p.id === lobby.hostId && (
                <span className="rounded bg-[#e8b23a] px-1 text-[10px] font-extrabold text-[#14181f]">
                  host
                </span>
              )}
              {p.id === lobby.youId && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(p.name)
                    setEditing(true)
                  }}
                  className="ml-auto rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-white/80 active:bg-white/20"
                >
                  rename
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {editing && (
        <div className="space-y-2 rounded-xl bg-black/30 p-3">
          <label className="block text-xs font-bold text-white/70">Your name</label>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveName()
              if (e.key === 'Escape') setEditing(false)
            }}
            maxLength={14}
            autoFocus
            className="w-full rounded-xl bg-white/12 px-3 py-3 text-sm font-bold text-white outline-none focus:bg-white/18"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={saveName}
              className="flex-1 rounded-xl bg-[#e8b23a] px-3 py-2.5 text-xs font-extrabold text-[#14181f] active:scale-[.98]"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="flex-1 rounded-xl bg-white/12 px-3 py-2.5 text-xs font-extrabold text-white active:scale-[.98]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-[#f0453a] px-3 py-2 text-center text-xs font-bold">{error}</p>
      )}

      <div className="mt-auto space-y-3">
        {isHost ? (
          <BigButton onClick={onStart} disabled={!enough}>
            {enough ? 'Deal the cards' : `Waiting for ${lobby.minPlayers - lobby.players.length} more…`}
          </BigButton>
        ) : (
          <p className="rounded-xl bg-white/8 px-4 py-4 text-center text-xs font-bold text-white/70">
            Waiting for {lobby.players.find((p) => p.id === lobby.hostId)?.name ?? 'the host'} to deal…
          </p>
        )}
        <p className="text-center text-[11px] leading-relaxed text-white/50">
          You are <span className="font-bold text-white/70">{you?.name ?? 'seated'}</span>. First to{' '}
          {SETS_TO_WIN} complete sets wins. Everyone plays on their own phone — nobody can see your
          hand.
        </p>
        <button type="button" onClick={onLeave} className="w-full py-2 text-xs font-bold text-white/50">
          leave room
        </button>
      </div>
    </main>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-8 text-center text-paper">
      {children}
    </main>
  )
}
