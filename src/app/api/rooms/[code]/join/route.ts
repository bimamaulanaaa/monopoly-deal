/** POST /api/rooms/:code/join — take a seat, or reclaim your own. */
import type { NextRequest } from 'next/server'
import { getStore } from '@/server/store'
import { normaliseCode } from '@/server/codes'
import { joinSchema } from '@/server/schema'
import { ensurePlayerId, ok, problem } from '@/server/respond'

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params
  const code = normaliseCode(raw)
  if (!code) return problem('BAD_CODE', 'That is not a valid room code.')

  const body = await req.json().catch(() => ({}))
  const parsed = joinSchema.safeParse(body)
  if (!parsed.success) return problem('BAD_REQUEST', 'Invalid name.')

  const playerId = await ensurePlayerId()
  const result = await getStore().join(code, parsed.data.name ?? '', playerId)
  if (!result.ok) return problem(result.code, result.message)
  return ok(result.room, playerId, { code })
}
