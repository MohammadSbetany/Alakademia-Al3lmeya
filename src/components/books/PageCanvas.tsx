'use client'

import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { showPage, type PageView } from './page-view'
import type { PdfEngine } from './pdf'
import { watchPointers } from './pointers'

export type PageControls = Pick<PageView, 'zoomBy' | 'move'>

type Props = {
  engine: () => Promise<PdfEngine>
  /** The page file, or null while it is not there */
  bytes: Uint8Array | null
  /** The name of the picture for screen readers */
  label: string
  onDrawn: () => void
  onFailed: () => void
  onZoom: (zoom: number) => void
  onSwipe: (step: -1 | 1) => void
  ref?: Ref<PageControls>
  /** Stands in the place of the page while there is none */
  children: ReactNode
}

export function PageCanvas({ engine, bytes, label, onDrawn, onFailed, onZoom, onSwipe, ref, children }: Props) {
  const areaRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const view = useRef<PageView | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const callbacks = useRef({ onDrawn, onFailed, onZoom, onSwipe })
  useLayoutEffect(() => {
    callbacks.current = { onDrawn, onFailed, onZoom, onSwipe }
  })

  useImperativeHandle(ref, () => ({
    zoomBy: (factor, at) => view.current?.zoomBy(factor, at),
    move: (dx, dy) => view.current?.move(dx, dy),
  }), [])

  useLayoutEffect(
    () => watchPointers(areaRef.current!, () => view.current, (step) => callbacks.current.onSwipe(step)),
    []
  )

  // Before the browser paints, so the last page is never seen with the number of the next one
  useLayoutEffect(() => {
    if (!bytes) return
    const zoom = (value: number) => {
      setZoomed(value > 1)
      callbacks.current.onZoom(value)
    }
    view.current = showPage(frameRef.current!, engine, bytes, {
      onDrawn: () => callbacks.current.onDrawn(),
      onFailed: () => callbacks.current.onFailed(),
      onZoom: zoom,
    })
    return () => {
      view.current?.close()
      view.current = null
      zoom(1)
    }
  }, [engine, bytes])

  return (
    // Not zoomed, a finger still scrolls the screen up and down: a page can be higher than the phone
    <div ref={areaRef} className={`relative min-h-72 select-none ${zoomed ? 'cursor-grab touch-none' : 'touch-pan-y'}`}>
      <div ref={frameRef} dir="ltr" role="img" aria-label={label} className="relative w-full overflow-hidden bg-surface" />
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">{children}</div>}
    </div>
  )
}
