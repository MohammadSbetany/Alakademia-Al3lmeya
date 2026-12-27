'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { canvasSize } from '@/components/books/gestures'
import { createPdfEngine, type PdfFile } from '@/components/books/pdf'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.readyResults
/** Pixels in the width of a page. More than a phone shows, so the text stays sharp when two fingers enlarge the page */
const SHARP_WIDTH = 1200

type Props = {
  bytes: Uint8Array
  /** Shown when the browser cannot show the file */
  failed: ReactNode
}

/** 4.12: all pages, one under the other. Only the pages near the screen have a picture, so a phone can hold 280 of them */
export function AnswersPages({ bytes, failed }: Props) {
  const [open, setOpen] = useState<{ file: PdfFile; count: number } | 'failed' | null>(null)

  useEffect(() => {
    let left = false
    let close = () => {}
    async function start() {
      const engine = await createPdfEngine()
      if (left) return engine.destroy()
      const file = engine.open(bytes)
      close = () => {
        file.destroy()
        engine.destroy()
      }
      const count = await file.count
      if (!left) setOpen({ file, count })
    }
    start().catch(() => { if (!left) setOpen('failed') })
    return () => {
      left = true
      close()
    }
  }, [bytes])

  if (open === 'failed') return failed
  if (!open) return <p role="status">{texts.answersLoading}</p>
  return (
    // As wide as the card on a phone
    <ol className="flex flex-col gap-3 max-sm:-mx-4">
      {Array.from({ length: open.count }, (_, index) => (
        <li key={index}>
          <Page file={open.file} number={index + 1} count={open.count} />
        </li>
      ))}
    </ol>
  )
}

function Page({ file, number, count }: { file: PdfFile; number: number; count: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!
    let near = false
    let drawing: { cancel(): void } | undefined

    async function draw() {
      const page = await file.pageAt(number)
      // Another drawing can have started while this one waited
      if (!near || drawing) return
      const { clientWidth, clientHeight } = canvas
      const size = canvasSize(clientWidth, clientHeight, Math.max(devicePixelRatio, SHARP_WIDTH / clientWidth))
      Object.assign(canvas, size)
      const job = page.render(canvas, size.width / page.width)
      drawing = job
      await job.done
    }
    /** Gives the memory back at once */
    function clear() {
      drawing?.cancel()
      drawing = undefined
      Object.assign(canvas, { width: 0, height: 0 })
    }

    const observer = new IntersectionObserver((entries) => {
      const now = entries[entries.length - 1].isIntersecting
      if (now === near) return
      near = now
      if (near) draw().catch(() => {}) // Cancelled, or the file is closed
      else clear()
    }, { rootMargin: '100% 0px' })
    observer.observe(canvas)
    return () => {
      near = false
      observer.disconnect()
      clear()
    }
  }, [file, number])

  return (
    // dir: a canvas takes the direction of the page, and pdfjs then puts every letter on the wrong side of its place
    <canvas
      ref={ref} dir="ltr" role="img" aria-label={fillText(texts.pageOf, { number, count })}
      className="aspect-[210/297] w-full border border-line bg-surface"
    />
  )
}
