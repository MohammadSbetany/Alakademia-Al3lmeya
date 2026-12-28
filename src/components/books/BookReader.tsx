'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { fillText, messages } from '@/lib/i18n'
import { convertArabicDigits } from '@/lib/security/normalize'
import { MAX_ZOOM, ZOOM_STEP } from './gestures'
import { replacePage, reloadPage } from './navigate'
import { PageCanvas, type PageControls } from './PageCanvas'
import { createPageStore, type PageFailure } from './page-store'
import { createPdfEngine, type PdfEngine } from './pdf'
import { isEnd, useAccessCheck, useSavedPosition, type End } from './session'
import { chooseWholePage, useWholePage } from './whole-page'

const texts = messages.books
// Below a whole page, so that it does not touch the buttons
const GAP_PX = 8
// One press of an arrow key on a zoomed page
const MOVE_PX = 80
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [0, MOVE_PX],
  ArrowDown: [0, -MOVE_PX],
  ArrowLeft: [MOVE_PX, 0],
  ArrowRight: [-MOVE_PX, 0],
}

type Props = {
  fileId: string
  pageCount: number
  title: string
  startPage: number
  /** Where the last page is saved. Without it, nothing is saved */
  editionId?: string
}

/** What is known about one try to load one page */
type Load = { key: string; bytes?: Uint8Array; drawn?: boolean; failure?: PageFailure }

/** One store and one worker for each open file */
function useResources(fileId: string, pageCount: number) {
  const engine = useRef<Promise<PdfEngine> | null>(null)
  const [store] = useState(() => createPageStore(fileId, pageCount))

  const getEngine = useCallback(() => {
    engine.current ??= createPdfEngine().catch((error: unknown) => {
      engine.current = null // The next try loads it again
      throw error
    })
    return engine.current
  }, [])

  // Together with the first page, not after it. The canvas asks again and shows a failure
  useEffect(() => void getEngine().catch(() => {}), [getEngine])

  useEffect(
    () => () => {
      store.clear()
      void engine.current?.then((pdf) => pdf.destroy()).catch(() => {})
      engine.current = null
    },
    [store]
  )
  return { store, getEngine }
}

/** Another file needs a new reader: pages of two files are never mixed */
export function BookReader(props: Props) {
  return <Reader key={props.fileId} {...props} />
}

function Reader({ fileId, pageCount, title, startPage, editionId }: Props) {
  const clamp = (page: number) => Math.min(Math.max(page, 1), pageCount)
  const [page, setPage] = useState(() => clamp(startPage))
  const [attempt, setAttempt] = useState(0)
  const [load, setLoad] = useState<Load>({ key: '' })
  const [wanted, setWanted] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [ended, setEnded] = useState<End | null>(null)
  const previousButton = useRef<HTMLButtonElement>(null)
  const nextButton = useRef<HTMLButtonElement>(null)
  const [zoom, setZoom] = useState(1)
  const controls = useRef<PageControls>(null)
  const zoomInButton = useRef<HTMLButtonElement>(null)
  const zoomOutButton = useRef<HTMLButtonElement>(null)
  const { store, getEngine } = useResources(fileId, pageCount)

  // A new page starts at its top, also when the user turned it at the end of a long one
  const pageTop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pageTop.current && pageTop.current.getBoundingClientRect().top < 0) pageTop.current.scrollIntoView()
  }, [page])

  // 9.16: a whole page stands between the top of the window and the page buttons
  const whole = useWholePage()
  const pageButtons = useRef<HTMLElement>(null)
  const room = () => (whole ? window.innerHeight - pageButtons.current!.offsetHeight - GAP_PX : null)
  // Once for each page, each press of the button and each height of the window, not again after a zoom
  const placed = useRef('')
  function showWhole() {
    const place = whole ? `${page} ${window.innerHeight}` : ''
    if (whole && placed.current !== place) pageTop.current?.scrollIntoView()
    placed.current = place
  }

  const key = `${page}:${attempt}`
  // Everything of another page or an earlier try does not count
  const current: Load = load.key === key ? load : { key }

  /** The book may not be seen any more: nothing of it stays */
  const end = useCallback(
    (reason: End) => {
      store.clear()
      setLoad({ key: '' })
      setEnded(reason)
      // Always with `expired`: the browser also deletes the cookie when the session ends
      if (reason === 'login') replacePage('/login?expired=1')
      if (reason === 'forbidden') replacePage('/403')
    },
    [store]
  )
  useAccessCheck(fileId, page, end)
  useSavedPosition(editionId, fileId, !ended && current.drawn ? page : null)

  useEffect(() => {
    if (ended) return
    let left = false
    void store.show(page).then((answer) => {
      if (left) return
      if (answer.ok) setLoad({ key, bytes: answer.bytes })
      else if (isEnd(answer.failure)) end(answer.failure)
      else setLoad({ key, failure: answer.failure })
    })
    return () => {
      left = true
    }
  }, [store, page, key, ended, end])

  const turn = useCallback(
    (step: number) => setPage((shown) => Math.min(Math.max(shown + step, 1), pageCount)),
    [pageCount]
  )

  // Arabic order: the next page is on the left. On a zoomed page, up and down move inside the page,
  // and with Shift also left and right
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.target instanceof HTMLInputElement) return
      const arrow = ARROWS[event.key]
      const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
      if (sideways && !event.shiftKey) turn(event.key === 'ArrowLeft' ? 1 : -1)
      else if (arrow && zoom > 1) controls.current?.move(...arrow)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [turn, zoom])

  function pressZoom(factor: number) {
    // As with the page buttons: the focus must not stay on a button that becomes disabled
    if (zoom * factor >= MAX_ZOOM) zoomOutButton.current?.focus()
    if (zoom * factor <= 1) zoomInButton.current?.focus()
    controls.current?.zoomBy(factor)
  }

  function press(step: number) {
    // A button that becomes disabled loses the focus, so the other one takes it
    const target = page + step
    if (target >= pageCount) previousButton.current?.focus()
    if (target <= 1) nextButton.current?.focus()
    turn(step)
  }

  function goTo(event: FormEvent) {
    event.preventDefault()
    const typed = convertArabicDigits(wanted).trim()
    const number = /^\d+$/.test(typed) ? Number(typed) : 0
    const valid = number >= 1 && number <= pageCount
    setInvalid(!valid)
    if (!valid) return
    setWanted('')
    setPage(number)
  }

  const position = fillText(texts.position, { number: page, count: pageCount })

  if (ended) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h1 className="text-xl font-bold">{title}</h1>
        {(ended === 'hidden' || ended === 'updated') && <p role="alert">{texts[ended]}</p>}
        {ended === 'updated' && <Button onClick={reloadPage}>{texts.openBook}</Button>}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-bold">{title}</h1>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="font-bold">
          {position}
        </p>
        <div className="flex flex-wrap gap-2">
          <div className="hidden lg:block">
            <Button variant={whole ? 'primary' : 'secondary'} aria-pressed={whole} onClick={() => chooseWholePage(!whole)}>
              {texts.wholePage}
            </Button>
          </div>
          <Button ref={zoomOutButton} variant="secondary" disabled={zoom <= 1} onClick={() => pressZoom(1 / ZOOM_STEP)}>
            {texts.zoomOut}
          </Button>
          <Button ref={zoomInButton} variant="secondary" disabled={zoom >= MAX_ZOOM} onClick={() => pressZoom(ZOOM_STEP)}>
            {texts.zoomIn}
          </Button>
        </div>
      </div>
      <div ref={pageTop}>
        <PageCanvas
          ref={controls}
          engine={getEngine}
          bytes={current.bytes ?? null}
          label={position}
          onZoom={setZoom}
          onSwipe={turn}
          room={room}
          whole={whole}
          onDrawn={() => {
            showWhole()
            setLoad({ ...current, drawn: true })
            void store.loadAhead(page).then((failure) => failure && isEnd(failure) && end(failure))
          }}
          onFailed={() => setLoad({ key, failure: 'network' })}
        >
          {current.failure ? (
            <>
              <p role="alert">{current.failure === 'storage' ? texts.openFailed : texts.pageFailed}</p>
              <Button onClick={() => setAttempt((tried) => tried + 1)}>{texts.retry}</Button>
            </>
          ) : (
            !current.drawn && <p role="status">{texts.pageLoading}</p>
          )}
        </PageCanvas>
      </div>

      {/* Always on the screen: a page of a book is higher than the window, also on a computer */}
      <nav
        ref={pageButtons}
        aria-label={texts.readerExtra.pages}
        className="sticky bottom-(--bottom-nav-height) flex flex-wrap gap-2 bg-page py-2"
      >
        {/* In an Arabic row the first button is on the right */}
        <Button ref={previousButton} variant="secondary" className="flex-1" disabled={page <= 1} onClick={() => press(-1)}>
          {texts.previousPage}
        </Button>
        <Button ref={nextButton} className="flex-1" disabled={page >= pageCount} onClick={() => press(1)}>
          {texts.nextPage}
        </Button>
      </nav>
      <form onSubmit={goTo} noValidate className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Input
            label={texts.goTo}
            value={wanted}
            onChange={(event) => setWanted(event.target.value)}
            error={invalid ? fillText(texts.pageInvalid, { count: pageCount }) : undefined}
            inputMode="numeric"
            autoComplete="off"
            enterKeyHint="go"
            dir="ltr"
            className="text-end"
          />
        </div>
        {/* mt-8: beside the field, below its label */}
        <Button type="submit" variant="secondary" className="mt-8">
          {texts.readerExtra.go}
        </Button>
      </form>
    </div>
  )
}
