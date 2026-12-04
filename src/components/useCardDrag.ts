'use client'

/**
 * Pointer-based card dragging.
 *
 * HTML5 drag-and-drop does not fire on touch devices, so this is built on
 * pointer events. Three details make it usable on a phone:
 *
 *  1. The hand is a horizontally scrolling rail, so a horizontal swipe must
 *     scroll it while a vertical lift drags the card. `touch-action: pan-x` on
 *     each card hands horizontal gestures to the browser and vertical ones to
 *     us, so the two gestures never fight.
 *  2. A real finger drag off a rail is rarely straight up. Requiring strict
 *     vertical dominance rejected most attempts and, worse, killed the gesture
 *     so the player had to lift and start again. Only a CLEARLY horizontal
 *     movement is treated as a scroll now, and an ambiguous one stays
 *     undecided rather than being thrown away.
 *  3. Holding still for a moment arms the drag regardless of direction, which
 *     is the familiar "pick up" gesture and rescues anyone whose swipe the
 *     heuristic would otherwise read as a scroll.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CardId } from '@/game/types'
import type { DropZone } from '@/game/hints'

/** Pointer travel, in px, before a movement-started drag begins. */
const DRAG_THRESHOLD = 8
/**
 * How much more horizontal than vertical a movement must be before we concede
 * it to the scrolling rail. 1 would mean "any diagonal counts as a scroll".
 */
const HORIZONTAL_BIAS = 1.6
/** Hold this long without travelling far and the card lifts anyway. */
const LONG_PRESS_MS = 240

export interface ActiveDrag {
  card: CardId
  x: number
  y: number
  over: DropZone | null
}

interface Gesture {
  pointerId: number
  card: CardId
  startX: number
  startY: number
  lastX: number
  lastY: number
  active: boolean
  moved: boolean
}

export function useCardDrag({
  zonesFor,
  onDrop,
  onTap,
}: {
  zonesFor: (card: CardId) => Set<DropZone>
  onDrop: (card: CardId, zone: DropZone) => void
  onTap: (card: CardId) => void
}) {
  const [drag, setDrag] = useState<ActiveDrag | null>(null)
  const gesture = useRef<Gesture | null>(null)
  // Zones are captured once per gesture: the board must not reshuffle its
  // valid targets halfway through a drag.
  const zones = useRef<Set<DropZone>>(new Set())
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearHold = useCallback(() => {
    if (holdTimer.current) clearTimeout(holdTimer.current)
    holdTimer.current = null
  }, [])

  /**
   * Find the innermost ELIGIBLE zone under the pointer.
   *
   * Zones nest: each property stack is its own zone inside the broader "board"
   * zone. Landing on a stack that cannot accept this card must not silently do
   * nothing, so ineligible zones are skipped and the search continues outward.
   */
  const hitTest = useCallback((x: number, y: number): DropZone | null => {
    let node: HTMLElement | null | undefined = document.elementFromPoint(x, y) as HTMLElement | null
    while (node) {
      const target: HTMLElement | null = node.closest<HTMLElement>('[data-drop]')
      if (!target) return null
      const zone = target.dataset.drop as DropZone | undefined
      if (zone && zones.current.has(zone)) return zone
      node = target.parentElement
    }
    return null
  }, [])

  const beginDrag = useCallback(
    (g: Gesture) => {
      g.active = true
      g.moved = true
      setDrag({ card: g.card, x: g.lastX, y: g.lastY, over: hitTest(g.lastX, g.lastY) })
    },
    [hitTest],
  )

  const start = useCallback(
    (card: CardId) => (e: React.PointerEvent) => {
      if (e.button !== 0) return
      // Start fresh unconditionally. A previous gesture whose pointerup or
      // pointercancel never arrived (an interrupting system gesture, a lost
      // pointer) would otherwise wedge dragging for the rest of the game.
      if (gesture.current) setDrag(null)
      clearHold()

      const g: Gesture = {
        pointerId: e.pointerId,
        card,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        active: false,
        moved: false,
      }
      gesture.current = g
      zones.current = zonesFor(card)

      // Capture keeps events coming if the finger leaves the card. It throws for
      // a pointer id the element does not own, which is harmless here because
      // the listeners are on window anyway.
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
      } catch {
        /* ignore */
      }

      if (zones.current.size > 0) {
        holdTimer.current = setTimeout(() => {
          const current = gesture.current
          if (!current || current !== g || current.active) return
          beginDrag(current)
        }, LONG_PRESS_MS)
      }
    },
    [zonesFor, beginDrag, clearHold],
  )

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const g = gesture.current
      if (!g || e.pointerId !== g.pointerId) return
      g.lastX = e.clientX
      g.lastY = e.clientY
      const dx = e.clientX - g.startX
      const dy = e.clientY - g.startY

      if (!g.active) {
        const travelled = Math.hypot(dx, dy)
        if (travelled > DRAG_THRESHOLD) {
          // Any real travel cancels the hold-to-lift timer.
          clearHold()
          g.moved = true
        }
        if (travelled < DRAG_THRESHOLD) return

        // Clearly horizontal: this belongs to the scrolling rail. Anything
        // ambiguous is left undecided so the player can keep going upward
        // instead of having to lift and retry.
        if (Math.abs(dx) > Math.abs(dy) * HORIZONTAL_BIAS) {
          gesture.current = null
          setDrag(null)
          return
        }
        if (Math.abs(dy) <= Math.abs(dx)) return

        // Nothing to drop this card on: let the press fall through to a tap.
        if (zones.current.size === 0) return

        beginDrag(g)
        return
      }

      g.moved = true
      e.preventDefault()
      setDrag({ card: g.card, x: e.clientX, y: e.clientY, over: hitTest(e.clientX, e.clientY) })
    }

    const finish = (e: PointerEvent) => {
      const g = gesture.current
      if (!g || e.pointerId !== g.pointerId) return
      gesture.current = null
      clearHold()

      if (!g.active) {
        // A press that never became a drag is a tap.
        if (!g.moved) onTap(g.card)
        setDrag(null)
        return
      }

      const zone = hitTest(e.clientX, e.clientY)
      setDrag(null)
      if (zone) onDrop(g.card, zone)
    }

    const cancel = () => {
      gesture.current = null
      clearHold()
      setDrag(null)
    }

    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [hitTest, onDrop, onTap, beginDrag, clearHold])

  return { drag, startDrag: start, activeZones: zones }
}
