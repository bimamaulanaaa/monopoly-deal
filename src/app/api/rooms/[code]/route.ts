/**
 * GET /api/rooms/:code — the full per-player snapshot.
 *
 * Idempotent and safe to call at any time; this is the resync path after a
 * reconnect or a returning-to-foreground event.
 */
import { getStore } from '@/server/store'
import { normaliseCode } from '@/server/codes'
import { currentPlayerId, ok, problem } from '@/server/respond'

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params
  const code = normaliseCode(raw)
  if (!code) return problem('BAD_CODE', 'That is not a valid room code.')

  const playerId = await currentPlayerId()
  if (!playerId) return problem('NOT_IN_ROOM', 'You have no identity for this room yet.')

  const result = await getStore().get(code, playerId)
  if (!result.ok) return problem(result.code, result.message)
  if (!result.room.seats.some((s) => s.id === playerId)) {
    return problem('NOT_IN_ROOM', 'You are not in that room.')
  }
  return ok(result.room, playerId)
}
