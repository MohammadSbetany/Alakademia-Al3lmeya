// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BookReader } from '@/components/books/BookReader'
import { fillText, messages } from '@/lib/i18n'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const texts = messages.books

// The pdfjs side: a page is drawn at once, and remembers which bytes it got
const engine = vi.hoisted(() => ({ created: 0, destroyed: 0, closed: 0 }))
vi.mock('@/components/books/pdf', () => ({
  IMAGE_DECODER_SUPPORTED: undefined,
  createPdfEngine: async () => {
    engine.created++
    return {
      open: (bytes: Uint8Array) => ({
        page: Promise.resolve({
          width: 100,
          height: 200,
          render: (canvas: HTMLCanvasElement) => {
            canvas.dataset.page = String(bytes[0])
            return { done: Promise.resolve(), cancel: () => {} }
          },
        }),
        destroy: () => engine.closed++,
      }),
      destroy: () => engine.destroyed++,
    }
  },
}))

type Request = { page: number; signal: AbortSignal; answer(response?: Response): void }
let requests: Request[]
let hold: boolean

const pageFile = (page: number) => new Response(new Uint8Array([page]))

beforeEach(() => {
  requests = []
  hold = false
  Object.assign(engine, { created: 0, destroyed: 0, closed: 0 })
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const page = Number(url.split('/').pop())
    return new Promise<Response>((resolve, reject) => {
      const request = { page, signal: init.signal!, answer: (response = pageFile(page)) => resolve(response) }
      requests.push(request)
      request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      if (!hold) request.answer()
    })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = (startPage = 1, pageCount = 10) =>
  render(<BookReader fileId="file-1" pageCount={pageCount} title="book" startPage={startPage} />)
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const position = (number: number, count = 10) => fillText(texts.position, { number, count })
const canvases = () => [...document.querySelectorAll('canvas')]
/** The page that is drawn, as soon as it is the only one */
const drawn = (page: number) => waitFor(() => expect(canvases().map((c) => c.dataset.page)).toEqual([String(page)]))
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)))
const asked = () => requests.map((request) => request.page)

describe('BookReader', () => {
  it('shows the start page, its number and a name for screen readers', async () => {
    open(3)
    await drawn(3)
    expect(screen.getByRole('img', { name: position(3) })).toBeTruthy()
    expect(screen.getByText(position(3)).getAttribute('aria-live')).toBe('polite')
    await waitFor(() => expect(screen.queryByText(texts.pageLoading)).toBeNull())
  })

  it('disables the previous button on the first page and the next one on the last', async () => {
    open(1, 3)
    expect(button(texts.previousPage).disabled).toBe(true)
    expect(button(texts.nextPage).disabled).toBe(false)
    fireEvent.click(button(texts.nextPage))
    fireEvent.click(button(texts.nextPage))
    expect(button(texts.nextPage).disabled).toBe(true)
    expect(button(texts.previousPage).disabled).toBe(false)
    expect(document.activeElement).toBe(button(texts.previousPage))
    await drawn(3)
  })

  it('puts the previous page on the right: first in a right-to-left row', () => {
    open()
    const names = [...screen.getByRole('navigation').querySelectorAll('button')].map((b) => b.textContent)
    expect(names.filter(Boolean)).toEqual([texts.previousPage, texts.nextPage])
  })

  it('opens the next page with the left arrow key and the previous one with the right arrow key', async () => {
    open()
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    await drawn(3)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await drawn(2)
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true }) // "Back" of the browser
    fireEvent.keyDown(screen.getByLabelText(texts.goTo), { key: 'ArrowLeft' })
    expect(screen.getByText(position(2))).toBeTruthy()
  })

  const go = (value: string) => {
    fireEvent.change(screen.getByLabelText(texts.goTo), { target: { value } })
    fireEvent.click(button(texts.readerExtra.go))
  }

  it.each([['7'], ['٧'], [' ٧ ']])('goes to the page %s', async (value) => {
    open()
    go(value)
    expect(screen.getByText(position(7))).toBeTruthy()
    await drawn(7)
  })

  it.each([['0'], ['11'], ['٢٠'], ['-1'], ['2.5'], ['abc'], ['']])('stays on the page for %j', async (value) => {
    open(4)
    go(value)
    expect(screen.getByRole('alert').textContent).toContain(fillText(texts.pageInvalid, { count: 10 }))
    expect(screen.getByText(position(4))).toBeTruthy()
    await drawn(4)
  })

  it('loads 2 pages ahead, one after another, and only after the shown page is there', async () => {
    hold = true
    open()
    expect(screen.getByText(texts.pageLoading)).toBeTruthy()
    expect(asked()).toEqual([1])
    requests[0].answer()
    await drawn(1)
    expect(asked()).toEqual([1, 2])
    requests[1].answer()
    await settle()
    expect(asked()).toEqual([1, 2, 3])
    requests[2].answer()
    await settle()
    expect(asked()).toEqual([1, 2, 3])
    // The next page is there already; only one new page is asked for
    hold = false
    fireEvent.click(button(texts.nextPage))
    await drawn(2)
    await settle()
    expect(asked()).toEqual([1, 2, 3, 4])
  })

  it('stops the pages ahead when the user jumps', async () => {
    hold = true
    open()
    requests[0].answer()
    await drawn(1)
    go('8')
    expect(requests[1].page).toBe(2)
    expect(requests[1].signal.aborted).toBe(true)
    await settle()
    expect(asked()).toEqual([1, 2, 8])
  })

  it('never shows an old page in the place of a new one', async () => {
    hold = true
    open()
    requests[0].answer()
    await drawn(1)
    fireEvent.click(button(texts.nextPage))
    expect(canvases()).toEqual([]) // The first page is gone at once
    fireEvent.click(button(texts.nextPage))
    await settle()
    expect(canvases()).toEqual([])
    requests.find((request) => request.page === 2)!.answer() // Too late
    await settle()
    expect(canvases()).toEqual([])
    requests.find((request) => request.page === 3)!.answer()
    await drawn(3)
  })

  it('offers to try a page again that could not be loaded', async () => {
    hold = true
    open()
    requests[0].answer(new Response(null, { status: 500 }))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(texts.pageFailed)
    hold = false
    fireEvent.click(button(texts.retry))
    await drawn(1)
  })

  it('has one worker for the visit and releases everything when it is left', async () => {
    const view = open()
    await drawn(1)
    fireEvent.click(button(texts.nextPage))
    await drawn(2)
    const canvas = canvases()[0]
    view.unmount()
    await settle()
    expect(engine).toEqual({ created: 1, destroyed: 1, closed: 2 })
    expect([canvas.width, canvas.height]).toEqual([0, 0])
  })
})

describe('BookReader, zoom and swipes', () => {
  const area = () => screen.getByRole('img').parentElement!
  // jsdom has no PointerEvent
  const pointer = (type: string, x: number, y: number, id = 1) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperty(event, 'pointerId', { value: id })
    act(() => void area().dispatchEvent(event))
  }
  const swipe = (dx: number, dy = 0) => {
    pointer('pointerdown', 200, 200)
    pointer('pointermove', 200 + dx, 200 + dy)
    pointer('pointerup', 200 + dx, 200 + dy)
  }

  it('turns the page with a swipe, from left to right to the next one', async () => {
    open(3)
    await drawn(3)
    swipe(80)
    await drawn(4)
    swipe(-80)
    await drawn(3)
    swipe(49)
    swipe(60, 90)
    expect(screen.getByText(position(3))).toBeTruthy()
  })

  it('zooms with the buttons up to 4 times, and then a drag does not turn the page', async () => {
    open(3)
    await drawn(3)
    expect(button(texts.zoomOut).disabled).toBe(true)
    fireEvent.click(button(texts.zoomIn))
    expect(button(texts.zoomOut).disabled).toBe(false)
    expect(area().className).toContain('touch-none')
    swipe(200)
    expect(screen.getByText(position(3))).toBeTruthy()
    for (let i = 0; i < 4; i++) fireEvent.click(button(texts.zoomIn))
    expect(button(texts.zoomIn).disabled).toBe(true)
    expect(document.activeElement).toBe(button(texts.zoomOut))
    // Another page is not zoomed
    fireEvent.click(button(texts.nextPage))
    expect(button(texts.zoomOut).disabled).toBe(true)
    expect(area().className).toContain('touch-pan-y')
  })

  it('zooms with two fingers without turning the page', async () => {
    open(3)
    await drawn(3)
    pointer('pointerdown', 100, 200, 1)
    pointer('pointerdown', 200, 200, 2)
    pointer('pointermove', 300, 200, 2)
    pointer('pointerup', 300, 200, 2)
    pointer('pointerup', 100, 200, 1)
    expect(button(texts.zoomOut).disabled).toBe(false)
    expect(screen.getByText(position(3))).toBeTruthy()
  })
})

describe('pdfjs', () => {
  const source = readFileSync('src/components/books/pdf.ts', 'utf8')

  it('keeps the choice of the image decoder in one constant', () => {
    expect(source.match(/isImageDecoderSupported:.*$/gm)).toEqual(['isImageDecoderSupported: IMAGE_DECODER_SUPPORTED,'])
  })

  it('draws no annotations', () => {
    expect(source).toContain('annotationMode: pdfjs.AnnotationMode.DISABLE')
  })
})
