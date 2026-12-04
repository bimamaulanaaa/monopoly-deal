'use client'

/**
 * Which ids in a list were not there last time.
 *
 * Used to animate only the cards that actually arrived. Comparing ids rather
 * than array identity matters: the online view is re-fetched every poll, so the
 * arrays are always new objects even when nothing changed. Keying on identity
 * would re-run the deal animation every 1.5 seconds.
 *
 * The first render deliberately reports everything as new, because that is the
 * opening deal and it should be dealt.
 */
import { useEffect, useRef, useState } from 'react'

export function useNewcomers(ids: readonly string[]): Set<string> {
  const seen = useRef<Set<string> | null>(null)
  const [fresh, setFresh] = useState<Set<string>>(() => new Set(ids))

  useEffect(() => {
    const now = new Set(ids)

    if (seen.current === null) {
      seen.current = now
      return
    }

    const added = ids.filter((id) => !seen.current!.has(id))
    seen.current = now

    if (added.length === 0) return
    setFresh(new Set(added))

    // Clear the marks once the animation has had time to run, so a later
    // re-render does not replay it.
    const t = setTimeout(() => setFresh(new Set()), 700)
    return () => clearTimeout(t)
    // Join on content, not array identity — see the note above.
  }, [ids.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps

  return fresh
}
