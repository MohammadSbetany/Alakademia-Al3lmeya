'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { canvasSize } from './gestures'
import type { PdfEngine, PdfFile, PdfPage } from './pdf'

type Props = {
  engine: () => Promise<PdfEngine>
  /** The page file, or null while it is not there */
  bytes: Uint8Array | null
  /** The name of the picture for screen readers */
  label: string
  onDrawn: () => void
  onFailed: () => void
  /** Stands in the place of the page while there is none */
  children: ReactNode
}

/** Gives the memory of a canvas back at once */
function release(canvas: Element) {
  const drawn = canvas as HTMLCanvasElement
  drawn.width = drawn.height = 0
  drawn.remove()
}

/** Draws one page into the frame, as wide as the frame. The returned function removes it again */
function showPage(
  frame: HTMLElement,
  engine: () => Promise<PdfEngine>,
  bytes: Uint8Array,
  { onDrawn, onFailed }: { onDrawn(): void; onFailed(): void }
): () => void {
  let closed = false
  let file: PdfFile | undefined
  let page: PdfPage | undefined
  let drawing: ReturnType<PdfPage['render']> | undefined
  let latest = 0
  let drawnWidth = 0

  // Each drawing has its own canvas, so an old one can never appear in the place of a newer one
  async function draw() {
    if (!page) return
    const run = ++latest
    drawing?.cancel()
    const width = frame.clientWidth
    const height = (width * page.height) / page.width
    const canvas = document.createElement('canvas')
    const size = canvasSize(width, height, window.devicePixelRatio || 1)
    canvas.width = size.width
    canvas.height = size.height
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    try {
      drawing = page.render(canvas, size.width / page.width)
      await drawing.done
    } catch {
      release(canvas)
      if (!closed && run === latest) onFailed()
      return
    }
    if (closed || run !== latest) return release(canvas)
    drawnWidth = width
    frame.style.height = `${height}px`
    frame.querySelectorAll('canvas').forEach(release)
    frame.append(canvas)
    onDrawn()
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
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    if (drawnWidth && frame.clientWidth !== drawnWidth) void draw()
  })
  resize?.observe(frame)

  return () => {
    closed = true
    resize?.disconnect()
    drawing?.cancel()
    file?.destroy()
    frame.querySelectorAll('canvas').forEach(release)
  }
}

export function PageCanvas({ engine, bytes, label, onDrawn, onFailed, children }: Props) {
  const frameRef = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onDrawn, onFailed })
  useLayoutEffect(() => {
    callbacks.current = { onDrawn, onFailed }
  })

  // Before the browser paints, so the last page is never seen with the number of the next one
  useLayoutEffect(() => {
    if (!bytes || !frameRef.current) return
    return showPage(frameRef.current, engine, bytes, {
      onDrawn: () => callbacks.current.onDrawn(),
      onFailed: () => callbacks.current.onFailed(),
    })
  }, [engine, bytes])

  return (
    <div className="relative min-h-72">
      <div ref={frameRef} dir="ltr" role="img" aria-label={label} className="w-full overflow-hidden bg-surface" />
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">{children}</div>}
    </div>
  )
}
