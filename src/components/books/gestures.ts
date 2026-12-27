// Arithmetic of the reader, without the browser

/** The largest canvas of iPhones is 16.7 million pixels */
export const MAX_CANVAS_PIXELS = 16_000_000
const MAX_CANVAS_SIDE = 8192

/** The size of the canvas in real pixels for a page that is shown with this size on the screen */
export function canvasSize(width: number, height: number, pixelRatio: number): { width: number; height: number } {
  const ratio = Math.min(
    pixelRatio,
    Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
    MAX_CANVAS_SIDE / Math.max(width, height)
  )
  return { width: Math.max(1, Math.floor(width * ratio)), height: Math.max(1, Math.floor(height * ratio)) }
}

export const MAX_ZOOM = 4
/** One press of a zoom button */
export const ZOOM_STEP = 1.5
const SWIPE_PX = 50

/** How the page stands in its frame: enlarged, and moved by (x, y) pixels, which are never above 0 */
export type View = { zoom: number; x: number; y: number }
export type Frame = { width: number; height: number }
export const FITTED: View = { zoom: 1, x: 0, y: 0 }

const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)
/** Zoom 1.0000001 after some pinching is not zoomed */
export const clampZoom = (zoom: number) => (zoom < 1.01 ? 1 : Math.min(zoom, MAX_ZOOM))

/** No empty space beside or under the page */
export function clampView({ zoom, x, y }: View, frame: Frame): View {
  return {
    zoom,
    x: between(x, frame.width * (1 - zoom), 0),
    y: between(y, frame.height * (1 - zoom), 0),
  }
}

/** Zooms so that the point (atX, atY) of the frame keeps the same place of the page */
export function zoomAt(view: View, zoom: number, atX: number, atY: number, frame: Frame): View {
  const next = clampZoom(zoom)
  const ratio = next / view.zoom
  return clampView({ zoom: next, x: atX - (atX - view.x) * ratio, y: atY - (atY - view.y) * ratio }, frame)
}

/** Moves the page. `restY` is what did not fit, for scrolling the screen when the frame is higher than it */
export function moveBy(view: View, dx: number, dy: number, frame: Frame): { view: View; restY: number } {
  const next = clampView({ zoom: view.zoom, x: view.x + dx, y: view.y + dy }, frame)
  return { view: next, restY: view.y + dy - next.y }
}

/** 1 for the next page, -1 for the previous one, 0 for no swipe. Arabic: from left to right is the next page */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= Math.abs(dy)) return 0
  return dx > 0 ? 1 : -1
}
