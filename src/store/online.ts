'use client'

/**
 * Online transport.
 *
 * The doorbell pattern from the architecture doc: a cheap poll of
 * GET /version carries no game data, and only a change in that number triggers
 * a fetch of the real per-player snapshot. Consequences:
 *
 *  - Hidden information is safe by construction. Even a fully observed poll
 *    stream reveals nothing but "something happened".
 *  - The poll is tiny, so 1.5s is affordable, and swapping in a websocket later
 *    means replacing one function rather than reworking the client.
 *
 * A submitted move returns the caller's fresh view in its own response, so the
 * acting player never waits for the next poll. Only rivals wait, by at most one
 * poll interval.
 */
import { create } from 'zustand'
import type { Move } from '@/game/moves'
import type { RoomPayload } from '@/server/respond'

/** How often to ring the doorbell. */
const POLL_MS = 1500
/**
 * Full resync interval regardless of the version number. Makes the delivery
 * contract at-most-once rather than exactly-once, so a missed change degrades
 * to a short delay instead of a frozen table.
 */
const RESYNC_MS = 10_000

export type Connection = 'live' | 'syncing' | 'offline'

export interface OnlineStore {
  code: string | null
  payload: RoomPayload | null
  error: string | null
  connection: Connection
  /** True while the very first snapshot is loading. */
  loading: boolean
  /**
   * The room exists but this device holds no seat in it — which is exactly what
   * following an invite link looks like. The UI offers a join form rather than
   * an error.
   */
  needsJoin: boolean
  connect: (code: string) => void
  /** Take a seat, or change your name if you already hold one. */
  join: (name: string) => Promise<boolean>
  /** Say something, react, or throw an emoji at a seat. */
  say: (kind: 'say' | 'emote' | 'throw', body: string, target?: string) => Promise<void>
  disconnect: () => void
  refresh: () => Promise<void>
  start: () => Promise<void>
  submit: (move: Move) => Promise<void>
  clearError: () => void
}

interface Timers {
  poll?: ReturnType<typeof setInterval>
  resync?: ReturnType<typeof setInterval>
}

const timers: Timers = {}

function clearTimers() {
  if (timers.poll) clearInterval(timers.poll)
  if (timers.resync) clearInterval(timers.resync)
  timers.poll = undefined
  timers.resync = undefined
}

async function readError(res: Response): Promise<{ code: string; message: string }> {
  try {
    const body = await res.json()
    return {
      code: body?.error?.code ?? 'UNKNOWN',
      message: body?.error?.message ?? `Request failed (${res.status})`,
    }
  } catch {
    return { code: 'UNKNOWN', message: `Request failed (${res.status})` }
  }
}

export const useOnline = create<OnlineStore>((set, get) => ({
  code: null,
  payload: null,
  error: null,
  connection: 'syncing',
  loading: true,
  needsJoin: false,

  connect: (code) => {
    clearTimers()
    set({ code, loading: true, connection: 'syncing', payload: null, error: null, needsJoin: false })
    void get().refresh()

    timers.poll = setInterval(async () => {
      const { code: current, payload } = get()
      if (!current) return
      try {
        const res = await fetch(`/api/rooms/${current}/version`, { cache: 'no-store' })
        if (!res.ok) {
          // A 404 here means the room is gone; anything else is transient.
          set({ connection: res.status === 404 ? 'offline' : 'syncing' })
          return
        }
        const { version } = (await res.json()) as { version: number }
        set({ connection: 'live' })
        if (!payload || version !== payload.version) await get().refresh()
      } catch {
        set({ connection: 'offline' })
      }
    }, POLL_MS)

    timers.resync = setInterval(() => {
      if (get().code) void get().refresh()
    }, RESYNC_MS)
  },

  disconnect: () => {
    clearTimers()
    set({ code: null, payload: null, loading: true, connection: 'syncing', needsJoin: false })
  },

  refresh: async () => {
    const code = get().code
    if (!code) return
    try {
      const res = await fetch(`/api/rooms/${code}`, { cache: 'no-store' })
      if (!res.ok) {
        const err = await readError(res)
        // No seat yet is not an error state: it is the invite-link path.
        if (err.code === 'NOT_IN_ROOM') {
          set({ needsJoin: true, loading: false, connection: 'live', error: null })
          return
        }
        set({ error: err.message, loading: false, connection: 'offline' })
        return
      }
      const payload = (await res.json()) as RoomPayload
      set({ payload, loading: false, connection: 'live', needsJoin: false })
    } catch {
      set({ connection: 'offline', loading: false })
    }
  },

  join: async (name) => {
    const code = get().code
    if (!code) return false
    try {
      const res = await fetch(`/api/rooms/${code}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!res.ok) {
        set({ error: (await readError(res)).message })
        return false
      }
      set({ payload: (await res.json()) as RoomPayload, error: null, needsJoin: false })
      return true
    } catch {
      set({ connection: 'offline' })
      return false
    }
  },

  say: async (kind, body, target) => {
    const code = get().code
    if (!code) return
    try {
      const res = await fetch(`/api/rooms/${code}/say`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind, body, target }),
      })
      if (!res.ok) {
        set({ error: (await readError(res)).message })
        return
      }
      // The response carries the fresh snapshot, so the message appears at once
      // for the sender and on the next poll for everyone else.
      set({ payload: (await res.json()) as RoomPayload, error: null })
    } catch {
      set({ connection: 'offline' })
    }
  },

  start: async () => {
    const code = get().code
    if (!code) return
    try {
      const res = await fetch(`/api/rooms/${code}/start`, { method: 'POST' })
      if (!res.ok) {
        set({ error: (await readError(res)).message })
        return
      }
      set({ payload: (await res.json()) as RoomPayload, error: null })
    } catch {
      set({ connection: 'offline' })
    }
  },

  submit: async (move) => {
    const code = get().code
    if (!code) return
    // One id per intent. If the response is lost the server still recognises a
    // resubmission of this same id as a duplicate rather than a second move.
    const clientMoveId = globalThis.crypto?.randomUUID?.() ?? `m-${Date.now()}-${Math.random()}`
    try {
      const res = await fetch(`/api/rooms/${code}/move`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientMoveId, move }),
      })
      const body = await res.json().catch(() => null)

      if (!res.ok) {
        // Rejections carry the caller's fresh view, so one round trip both
        // reports the problem and reconciles the client.
        set({
          error: body?.error?.message ?? 'That move was refused.',
          payload: body && 'version' in body ? (body as RoomPayload) : get().payload,
        })
        return
      }
      set({ payload: body as RoomPayload, error: null, connection: 'live' })
    } catch {
      // The move may or may not have landed. Rather than guess, resync: the
      // server is the authority and its snapshot settles it.
      set({ connection: 'offline' })
      await get().refresh()
    }
  },

  clearError: () => set({ error: null }),
}))

// Dev-only debugging handle, matching the local store. Never in production.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  ;(window as unknown as { __online: unknown }).__online = useOnline
}
