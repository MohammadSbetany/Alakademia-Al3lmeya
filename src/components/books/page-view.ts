// One page in its frame: draws it, zooms it and moves it. Plain DOM code, without React.
import { canvasSize, clampView, FITTED, moveBy, zoomAt, type View } from './gestures'
import type { PdfEngine, PdfFile, PdfPage } from './pdf'

// Fingers or keys often go on for a moment, so the sharp drawing waits for them
const REDRAW_MS = 150

export type PageView = {
  zoom(): number
  /** Zooms around a point of the screen, or around the middle of the visible part */
  zoomBy(factor: number, at?: { x: number; y: number }): void
  /** Moves the zoomed page, and scrolls the screen by what is left over */
  move(dx: number, dy: number): void
  /** After another answer of `room`: the page not zoomed, in its new size */
  refit(): void
  close(): void
}

type Events = {
  onDrawn(): void
  onFailed(): void
  onZoom(zoom: number): void
  /** The height that a whole page may have (9.16). Null: the page is as wide as its place */
  room(): number | null
}

/** Gives the memory of a canvas back at once */
function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
  canvas.remove()
}

export function showPage(
  frame: HTMLElement,
  engine: () => Promise<PdfEngine>,
  bytes: Uint8Array,
  { onDrawn, onFailed, onZoom, room }: Events
): PageView {
  let closed = false
  let file: PdfFile | undefined
  let page: PdfPage | undefined
  let drawing: ReturnType<PdfPage['render']> | undefined
  let latest = 0
  let drawnWidth: number | undefined
  let view: View = FITTED
  let timer: ReturnType<typeof setTimeout> | undefined

  const size = () => ({ width: frame.clientWidth, height: frame.clientHeight })
  /** The place of the frame is never narrower than the page */
  function wantedWidth({ width, height }: PdfPage) {
    const widest = frame.parentElement!.clientWidth
    const highest = room()
    return highest === null ? widest : Math.min(widest, Math.floor((highest * width) / height))
  }
  const releaseAll = () => frame.querySelectorAll('canvas').forEach(release)

  function place(canvas = frame.querySelector('canvas')) {
    if (!canvas) return
    canvas.style.width = canvas.style.height = `${view.zoom * 100}%`
    canvas.style.transform = `translate(${view.x}px, ${view.y}px)`
  }

  // Each drawing has its own canvas, so an old one can never appear in the place of a newer one
  async function draw() {
    if (!page) return
    const run = ++latest
    drawing?.cancel()
    const width = wantedWidth(page)
    const height = (width * page.height) / page.width
    const pixels = canvasSize(width * view.zoom, height * view.zoom, window.devicePixelRatio || 1)
    const canvas = document.createElement('canvas')
    canvas.width = pixels.width
    canvas.height = pixels.height
    // The moves are counted from the left, so the start of the canvas is its left side
    canvas.dir = 'ltr'
    canvas.className = 'absolute top-0 start-0 origin-top-left'
    try {
      drawing = page.render(canvas, pixels.width / page.width)
      await drawing.done
    } catch {
      release(canvas)
      // A failed zoom leaves the page as it was, only less sharp
      if (!closed && run === latest && drawnWidth === undefined) onFailed()
      return
    }
    if (closed || run !== latest) return release(canvas)
    drawnWidth = width
    frame.style.width = room() === null ? '' : `${width}px`
    frame.style.height = `${height}px`
    releaseAll()
    frame.append(canvas)
    view = clampView(view, size())
    place(canvas)
    onDrawn()
  }

  function redrawSoon() {
    clearTimeout(timer)
    timer = setTimeout(() => void draw(), REDRAW_MS)
  }

  void (async () => {
    try {
      const pdf = await engine()
      if (closed) return
      file = pdf.open(bytes)
      page = await file.page
      if (!closed) await draw()
    } catch {
      if (!closed) onFailed()
    }
  })()

  // A turned phone or another window size
  const fitAgain = () => {
    if (page && drawnWidth !== undefined && wantedWidth(page) !== drawnWidth) void draw()
  }
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitAgain)
  resize?.observe(frame.parentElement!)
  // Only the height of the window
  window.addEventListener('resize', fitAgain)

  return {
    zoom: () => view.zoom,
    zoomBy(factor, at) {
      if (drawnWidth === undefined) return
      const box = frame.getBoundingClientRect()
      const x = at ? at.x - box.left : box.width / 2
      const y = at ? at.y - box.top : (Math.max(box.top, 0) + Math.min(box.bottom, window.innerHeight)) / 2 - box.top
      const before = view.zoom
      view = zoomAt(view, view.zoom * factor, x, y, size())
      if (view.zoom === before) return
      place()
      onZoom(view.zoom)
      redrawSoon()
    },
    move(dx, dy) {
      const moved = moveBy(view, dx, dy, size())
      view = moved.view
      place()
      if (moved.restY) window.scrollBy(0, -moved.restY)
    },
    refit() {
      if (view.zoom > 1) {
        view = FITTED
        onZoom(1)
      }
      void draw()
    },
    close() {
      closed = true
      window.removeEventListener('resize', fitAgain)
      clearTimeout(timer)
      resize?.disconnect()
      drawing?.cancel()
      file?.destroy()
      releaseAll()
    },
  }
}
