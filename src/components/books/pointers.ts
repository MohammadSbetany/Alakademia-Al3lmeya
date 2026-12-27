// Swipes, moving and zooming with two fingers or a mouse, on the area of the page
import { swipeStep } from './gestures'
import type { PageView } from './page-view'

type Point = { x: number; y: number }

export function watchPointers(
  area: HTMLElement,
  view: () => PageView | null,
  onSwipe: (step: -1 | 1) => void
): () => void {
  const fingers = new Map<number, Point>()
  let start: Point = { x: 0, y: 0 }
  let severalFingers = false

  const zoomed = () => (view()?.zoom() ?? 1) > 1
  const pair = () => {
    const [a, b] = [...fingers.values()]
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }

  function down(event: PointerEvent) {
    // The button to try again keeps its click
    if (event.button > 0 || (event.target as Element).closest('button')) return
    if (!fingers.size) severalFingers = false
    else severalFingers = true
    start = { x: event.clientX, y: event.clientY }
    fingers.set(event.pointerId, start)
    try {
      area.setPointerCapture(event.pointerId) // The finger may leave the page
    } catch {
      // Already lifted again
    }
  }

  function move(event: PointerEvent) {
    const last = fingers.get(event.pointerId)
    if (!last) return
    const point = { x: event.clientX, y: event.clientY }
    if (fingers.size > 1) {
      const before = pair()
      fingers.set(event.pointerId, point)
      const after = pair()
      if (before.distance) view()?.zoomBy(after.distance / before.distance, after)
      view()?.move(after.x - before.x, after.y - before.y)
      return
    }
    fingers.set(event.pointerId, point)
    if (zoomed()) view()?.move(point.x - last.x, point.y - last.y)
  }

  function up(event: PointerEvent) {
    if (!fingers.delete(event.pointerId) || fingers.size || severalFingers || zoomed()) return
    const step = swipeStep(event.clientX - start.x, event.clientY - start.y)
    if (step) onSwipe(step)
  }

  const cancel = (event: PointerEvent) => void fingers.delete(event.pointerId)
  // With two fingers the screen must not scroll while the page is zoomed
  const touch = (event: TouchEvent) => {
    if (event.touches.length > 1) event.preventDefault()
  }

  area.addEventListener('pointerdown', down)
  area.addEventListener('pointermove', move)
  area.addEventListener('pointerup', up)
  area.addEventListener('pointercancel', cancel)
  area.addEventListener('touchmove', touch, { passive: false })
  return () => {
    area.removeEventListener('pointerdown', down)
    area.removeEventListener('pointermove', move)
    area.removeEventListener('pointerup', up)
    area.removeEventListener('pointercancel', cancel)
    area.removeEventListener('touchmove', touch)
  }
}
