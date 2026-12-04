/**
 * POST /api/rooms/:code/move — submit one move.
 *
 * The response always carries the caller's fresh view, including on rejection,
 * so a client that was working from a stale snapshot reconciles in a single
 * round trip instead of having to re-fetch.
 */
import type { NextRequest } from 'next/server'
import { getStore } from '@/server/store'
import { normaliseCode } from '@/server/codes'
import { moveRequestSchema } from '@/server/schema'
import { currentPlayerId, ok, payloadFor, problem } from '@/server/respond'
import type { Move } from '@/game/moves'

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params
  const code = normaliseCode(raw)
  if (!code) return problem('BAD_CODE', 'That is not a valid room code.')

  const playerId = await currentPlayerId()
  if (!playerId) return problem('NOT_IN_ROOM', 'You are not in that room.')

  const body = await req.json().catch(() => null)
  const parsed = moveRequestSchema.safeParse(body)
  if (!parsed.success) {
    return problem('BAD_REQUEST', 'That move is not a shape the server understands.')
  }

  const result = await getStore().move(
    code,
    playerId,
    parsed.data.clientMoveId,
    parsed.data.move as Move,
  )

  if (!result.ok) {
    // An illegal move is a normal event on a network: send the truth back.
    return problem(
      result.code,
      result.message,
      result.room ? payloadFor(result.room, playerId) : {},
    )
  }
  return ok(result.room, playerId, { replayed: result.replayed })
}
