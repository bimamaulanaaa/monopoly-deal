import { describe, it, expect, beforeEach } from 'vitest'
import { MemoryRoomStore, SupabaseRoomStore, lobbyOf, normaliseSupabaseUrl } from './store'
import { runStoreContract } from './store.contract'
import { normaliseCode, generateCode, CODE_ALPHABET, CODE_LENGTH } from './codes'
import { mintIdentity, readIdentity } from './identity'

let store: MemoryRoomStore
beforeEach(() => {
  store = new MemoryRoomStore()
})

const host = 'host-id'

async function roomWith(count: number) {
  const created = await store.create('Ana', host)
  const code = created.room.code
  const ids = [host]
  for (let i = 1; i < count; i++) {
    const id = `p-${i}`
    const r = await store.join(code, `P${i}`, id)
    expect(r.ok).toBe(true)
    ids.push(id)
  }
  return { code, ids }
}

describe('room codes', () => {
  it('generates codes of the right length from the safe alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const c = generateCode()
      expect(c).toHaveLength(CODE_LENGTH)
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch)
    }
  })

  it('excludes every visually ambiguous glyph', () => {
    for (const ch of ['0', 'O', '1', 'I', 'L']) {
      expect(CODE_ALPHABET.includes(ch), `${ch} must not be in the alphabet`).toBe(false)
    }
  })

  it('accepts sloppy human input', () => {
    expect(normaliseCode(' ab2c ')).toBe('AB2C')
    expect(normaliseCode('AB-2C')).toBe('AB2C')
    expect(normaliseCode('ab 2c')).toBe('AB2C')
  })

  it('REJECTS ambiguous glyphs rather than remapping them', () => {
    // Remapping would silently send a player into a different, valid room.
    expect(normaliseCode('AB2O')).toBeNull()
    expect(normaliseCode('AB20')).toBeNull()
    expect(normaliseCode('AB2I')).toBeNull()
    expect(normaliseCode('AB2L')).toBeNull()
    expect(normaliseCode('AB21')).toBeNull()
  })

  it('rejects wrong lengths', () => {
    expect(normaliseCode('AB2')).toBeNull()
    expect(normaliseCode('AB2CD')).toBeNull()
    expect(normaliseCode('')).toBeNull()
  })
})

describe('identity cookie', () => {
  it('round-trips a signed id', () => {
    const { playerId, cookie } = mintIdentity()
    expect(readIdentity(cookie)).toBe(playerId)
  })

  it('rejects a tampered id', () => {
    const { cookie } = mintIdentity()
    const [id, sig] = cookie.split('.')
    expect(readIdentity(`${id}x.${sig}`)).toBeNull()
  })

  it('rejects a tampered signature', () => {
    const { playerId } = mintIdentity()
    expect(readIdentity(`${playerId}.deadbeef`)).toBeNull()
  })

  it('rejects junk', () => {
    expect(readIdentity(undefined)).toBeNull()
    expect(readIdentity('')).toBeNull()
    expect(readIdentity('nodot')).toBeNull()
    expect(readIdentity('.onlysig')).toBeNull()
  })

  it('mints a distinct id each time', () => {
    const seen = new Set(Array.from({ length: 50 }, () => mintIdentity().playerId))
    expect(seen.size).toBe(50)
  })
})


// ---------------------------------------------------------------------------
// The behavioural contract, run against every configured backend.
// ---------------------------------------------------------------------------

runStoreContract('memory', () => new MemoryRoomStore())

// Supabase runs only when credentials are present, so `npm test` verifies a
// real database once it is configured and stays green when it is not.
const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const hasSupabase = Boolean(supabaseUrl && supabaseKey)

/*
 * A generous timeout for the Supabase run ONLY.
 *
 * Every assertion here is several HTTP round trips to a real database, so the
 * 5s default makes the suite a measure of the network rather than of the code:
 * the same commit passed in October and timed out in November. The memory store
 * deliberately keeps the strict default — a memory-backed test that takes five
 * seconds really is a bug.
 */
describe.skipIf(!hasSupabase)('supabase backend', { timeout: 60_000 }, () => {
  runStoreContract('supabase', () => new SupabaseRoomStore(supabaseUrl!, supabaseKey!))
})

describe.skipIf(hasSupabase)('supabase backend (skipped)', () => {
  it('is skipped until SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set', () => {
    expect(hasSupabase).toBe(false)
  })
})

describe('presence', () => {
  it('marks a seat that has gone quiet as away', async () => {
    const store = new MemoryRoomStore()
    const created = await store.create('Ana', 'host')
    if (!created.ok) throw new Error('setup')
    await store.join(created.room.code, 'Bo', 'bo')
    const got = await store.get(created.room.code, 'host')
    if (!got.ok) throw new Error('setup')
    got.room.seats[1].lastSeen = Date.now() - 60_000
    const lobby = lobbyOf(got.room, 'host')
    expect(lobby.players.find((p) => p.id === 'bo')?.connected).toBe(false)
    expect(lobby.players.find((p) => p.id === 'host')?.connected).toBe(true)
  })
})

describe('SUPABASE_URL normalisation', () => {
  // The dashboard labels this value "API URL" and shows it WITH the /rest/v1
  // path, but supabase-js appends that itself. Pasting it verbatim would produce
  // /rest/v1/rest/v1/... requests, so both forms must be accepted.
  it('strips the /rest/v1 path the dashboard displays', () => {
    expect(normaliseSupabaseUrl('https://abc.supabase.co/rest/v1/')).toBe('https://abc.supabase.co')
    expect(normaliseSupabaseUrl('https://abc.supabase.co/rest/v1')).toBe('https://abc.supabase.co')
  })

  it('leaves a correct project origin alone', () => {
    expect(normaliseSupabaseUrl('https://abc.supabase.co')).toBe('https://abc.supabase.co')
  })

  it('tolerates trailing slashes and whitespace', () => {
    expect(normaliseSupabaseUrl('  https://abc.supabase.co///  ')).toBe('https://abc.supabase.co')
  })

  it('strips the other service paths too', () => {
    for (const svc of ['auth', 'storage', 'realtime', 'functions']) {
      expect(normaliseSupabaseUrl(`https://abc.supabase.co/${svc}/v1`)).toBe('https://abc.supabase.co')
    }
  })

  it('does not mangle a self-hosted URL with a base path', () => {
    expect(normaliseSupabaseUrl('https://db.example.com/supabase')).toBe(
      'https://db.example.com/supabase',
    )
  })
})
