/**
 * GET /api/rooms/:code/version — the doorbell.
 *
 * Deliberately tiny and free of game data: a poller hits this every second or
 * so and only fetches the real snapshot when the number changes. Keeping game
 * state out of this response is what makes polling cheap AND safe.
 */
import { NextResponse } from 'next/server'
import { getStore } from '@/server/store'
import { normaliseCode } from '@/server/codes'
import { currentPlayerId, problem } from '@/server/respond'

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params
  const code = normaliseCode(raw)
  if (!code) return problem('BAD_CODE', 'That is not a valid room code.')

  const playerId = await currentPlayerId()
  const result = await getStore().get(code, playerId)
  if (!result.ok) return problem(result.code, result.message)

  return NextResponse.json(
    { version: result.room.version, started: Boolean(result.room.state) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
