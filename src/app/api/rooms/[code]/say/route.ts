/**
 * POST /api/rooms/:code/say — table talk.
 *
 * Chat, reactions and thrown emoji all come through here. None of them touch
 * the game state: the store appends to a separate list the rules engine never
 * reads, so nothing said at the table can change what is on it.
 */
import type { NextRequest } from 'next/server'
import { getStore } from '@/server/store'
import { normaliseCode } from '@/server/codes'
import { sayRequestSchema } from '@/server/schema'
import { currentPlayerId, ok, problem } from '@/server/respond'

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params
  const code = normaliseCode(raw)
  if (!code) return problem('BAD_CODE', 'That is not a valid room code.')

  const playerId = await currentPlayerId()
  if (!playerId) return problem('NOT_IN_ROOM', 'You are not in that room.')

  const body = await req.json().catch(() => null)
  const parsed = sayRequestSchema.safeParse(body)
  if (!parsed.success) return problem('BAD_MESSAGE', 'That is not something you can send.')

  const result = await getStore().say(
    code,
    playerId,
    parsed.data.kind,
    parsed.data.body,
    parsed.data.target,
  )
  if (!result.ok) return problem(result.code, result.message)
  return ok(result.room, playerId)
}
