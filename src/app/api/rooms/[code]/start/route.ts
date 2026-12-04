/** POST /api/rooms/:code/start — host deals the cards. */
import { getStore } from '@/server/store'
import { normaliseCode } from '@/server/codes'
import { currentPlayerId, ok, problem } from '@/server/respond'

export async function POST(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params
  const code = normaliseCode(raw)
  if (!code) return problem('BAD_CODE', 'That is not a valid room code.')

  const playerId = await currentPlayerId()
  if (!playerId) return problem('NOT_IN_ROOM', 'You are not in that room.')

  const result = await getStore().start(code, playerId)
  if (!result.ok) return problem(result.code, result.message)
  return ok(result.room, playerId)
}
