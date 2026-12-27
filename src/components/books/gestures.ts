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
