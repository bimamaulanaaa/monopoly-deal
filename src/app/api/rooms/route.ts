/** POST /api/rooms — create a room and take the host seat. */
import type { NextRequest } from 'next/server'
import { getStore } from '@/server/store'
import { nameSchema } from '@/server/schema'
import { ensurePlayerId, ok, problem } from '@/server/respond'

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const parsed = nameSchema.safeParse(body)
  if (!parsed.success) return problem('BAD_REQUEST', 'Invalid name.')

  // Creating a room grants a seat, so this is one of the two places that mint
  // an identity.
  const playerId = await ensurePlayerId()
  const result = await getStore().create(parsed.data.name ?? '', playerId)
  // Creation can now fail for real: the shared store may be unreachable.
  if (!result.ok) return problem(result.code, result.message)
  return ok(result.room, playerId, { code: result.room.code })
}
