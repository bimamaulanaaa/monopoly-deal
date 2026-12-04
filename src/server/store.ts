/**
 * Store selection.
 *
 * Supabase when credentials are present, otherwise the in-memory store. The two
 * implement the same `RoomStore` contract and share all validation via room.ts,
 * so nothing above this file knows or cares which one is active.
 */
import type { RoomStore } from './room'
import { MemoryRoomStore } from './store-memory'
import { SupabaseRoomStore } from './store-supabase'

export * from './room'
export { MemoryRoomStore } from './store-memory'
export { SupabaseRoomStore } from './store-supabase'

/**
 * Held on globalThis so Next's dev-server module reloading does not wipe every
 * room on each edit.
 */
const globalForStore = globalThis as unknown as { __dealStore?: RoomStore }

let announced = false

/**
 * supabase-js wants the project ORIGIN and appends `/rest/v1` itself. The
 * dashboard displays the value as "API URL" including that path, so pasting it
 * verbatim is a very easy mistake and produces `/rest/v1/rest/v1/...` 404s.
 * Accept either form rather than making people debug it.
 */
export function normaliseSupabaseUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '')
  url = url.replace(/\/rest\/v1$/, '')
  // Same trap for the other service paths, in case someone grabs one of those.
  url = url.replace(/\/(auth|storage|realtime|functions)\/v1$/, '')
  return url
}

function supabaseCredentials(): { url: string; key: string } | null {
  const raw = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
  const url = raw ? normaliseSupabaseUrl(raw) : undefined
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (url && key) {
    if (raw && raw.trim().replace(/\/+$/, '') !== url) {
      console.warn(
        `[deal-cards] SUPABASE_URL included a service path; using the project origin instead: ${url}`,
      )
    }
    return { url, key }
  }

  // Half-configured is a mistake worth naming: it silently falls back to a
  // store that cannot work on serverless.
  if (url && !key) {
    console.error(
      '[deal-cards] SUPABASE_URL is set but SUPABASE_SERVICE_ROLE_KEY is missing. ' +
        'Falling back to the in-memory store.',
    )
  }
  return null
}

export function getStore(): RoomStore {
  if (globalForStore.__dealStore) return globalForStore.__dealStore

  const creds = supabaseCredentials()
  if (creds) {
    globalForStore.__dealStore = new SupabaseRoomStore(creds.url, creds.key)
    if (!announced) {
      announced = true
      console.log('[deal-cards] room store: supabase')
    }
    return globalForStore.__dealStore
  }

  globalForStore.__dealStore = new MemoryRoomStore()
  if (!announced) {
    announced = true
    if (process.env.NODE_ENV === 'production' && !process.env.ALLOW_MEMORY_STORE) {
      // On serverless each instance has its own heap: rooms would vanish at
      // random as requests land on different lambdas. This must be loud.
      console.error(
        '[deal-cards] FATAL-ish: the in-memory room store is running in production. ' +
          'Rooms will disappear unpredictably across serverless instances. ' +
          'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or set ALLOW_MEMORY_STORE=1 ' +
          'to acknowledge single-instance hosting.',
      )
    } else {
      console.log('[deal-cards] room store: memory')
    }
  }
  return globalForStore.__dealStore
}
