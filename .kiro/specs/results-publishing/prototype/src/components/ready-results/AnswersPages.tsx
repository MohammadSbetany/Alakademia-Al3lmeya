'use client'

import { useEffect, useRef, useState } from 'react'
import { canvasSize } from '@/components/books/gestures'
import { createPdfEngine, type PdfFile } from '@/components/books/pdf'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.readyResults

/** 4.12: all pages, one under the other. Only the pages near the screen have a picture, so a phone can hold 250 pages */
export function AnswersPages({ bytes }: { bytes: Uint8Array }) {
  const [open, setOpen] = useState<{ file: PdfFile; count: number } | null | 'failed'>(null)

  useEffect(() => {
    let ended = false, end = () => {}
    async function start() {
      const engine = await createPdfEngine()
      if (ended) return engine.destroy()
      const file = engine.open(bytes)
      end = () => { file.destroy(); engine.destroy() }
      const count = await file.count
      if (!ended) setOpen({ file, count })
    }
    start().catch(() => { if (!ended) setOpen('failed') })
    return () => { ended = true; end() }
  }, [bytes])

  // The file itself is fine, so the buttons above stay
  if (open === 'failed') return <ErrorMessage id="answers-preview">{texts.answersFailed}</ErrorMessage>
  if (!open) return <p role="status">{texts.answersLoading}</p>
  return (
    <ol className="flex flex-col gap-3">
      {Array.from({ length: open.count }, (_, i) => <li key={i}><Page file={open.file} number={i + 1} count={open.count} /></li>)}
    </ol>
  )
}

function Page({ file, number, count }: { file: PdfFile; number: number; count: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const element = canvas.current!
    let near = false, drawing: { cancel(): void } | undefined
    const clear = () => { drawing?.cancel(); drawing = undefined; element.width = element.height = 0 } // Gives the memory back at once
    async function draw() {
      const page = await file.pageAt(number)
      if (!near) return
      const size = canvasSize(element.clientWidth, element.clientHeight, window.devicePixelRatio)
      element.width = size.width; element.height = size.height
      const job = page.render(element, size.width / page.width)
      drawing = job
      await job.done
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting === near) return
      near = entry.isIntersecting
      if (near) draw().catch(() => {}) // Cancelled, or the page is closed
      else clear()
    }, { rootMargin: '100% 0px' })
    observer.observe(element)
    return () => { near = false; observer.disconnect(); clear() }
  }, [file, number])

  // dir: a canvas takes the direction of the page, and pdfjs then puts every letter on the wrong side of its place
  return <canvas ref={canvas} dir="ltr" role="img" aria-label={fillText(texts.pageOf, { number, count })} className="aspect-[210/297] w-full rounded border border-line bg-white" />
}
