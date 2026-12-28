// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BookReader } from '@/components/books/BookReader'
import { chooseWholePage } from '@/components/books/whole-page'
import { LogoutButton } from '@/components/layout/LogoutButton'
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

const browser = vi.hoisted(() => ({ replacePage: vi.fn(), reloadPage: vi.fn() }))
vi.mock('@/components/books/navigate', () => browser)
vi.mock('@/app/actions/auth', () => ({ logoutUser: () => {} }))

type Request = { page: number; signal: AbortSignal; answer(response?: Response): void }
let requests: Request[]
let hold: boolean
/** What the server says to every request from now on, instead of the page */
let refusal: (() => Response) | null
let saved: { url: string; init: RequestInit }[]
let checks: string[]

/** Whether the window is as wide as that of a computer. jsdom has no matchMedia */
let computer: boolean

const pageFile = (page: number) => new Response(new Uint8Array([page]))

beforeEach(() => {
  requests = []
  hold = false
  computer = false
  vi.stubGlobal('matchMedia', () => ({ matches: computer, addEventListener: () => {}, removeEventListener: () => {} }))
  refusal = null
  saved = []
  checks = []
  Object.assign(engine, { created: 0, destroyed: 0, closed: 0 })
  browser.replacePage.mockReset()
  browser.reloadPage.mockReset()
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (init.method === 'PUT') {
      saved.push({ url, init })
      return Promise.reject(new TypeError('no connection'))
    }
    if (init.method) checks.push(init.method)
    if (refusal) {
      const response = refusal()
      return Promise.resolve(init.method === 'HEAD' && !response.redirected ? new Response(null, response) : response)
    }
    if (init.method === 'HEAD') return Promise.resolve(new Response())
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

const open = (startPage = 1, pageCount = 10, editionId?: string) =>
  render(
    <BookReader fileId="file-1" editionId={editionId} pageCount={pageCount} title="book" startPage={startPage} />
  )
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

describe('BookReader, a whole page (9.16)', () => {
  const toggle = () => button(texts.wholePage)
  const frame = () => screen.getByRole('img')
  let scrolls: number

  // The page of the engine is 100 × 200. The buttons below it have 60 px, and 8 px stay free
  beforeEach(() => {
    computer = true
    scrolls = 0
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60)
    HTMLElement.prototype.scrollIntoView = () => void scrolls++
    vi.stubGlobal('innerHeight', 668)
  })
  afterEach(() => {
    chooseWholePage(false)
    vi.restoreAllMocks()
  })
  const size = (width: string, height: string) =>
    waitFor(() => expect([frame().style.width, frame().style.height]).toEqual([width, height]))

  it('fits the page to the height of the window, and back', async () => {
    open(3)
    await drawn(3)
    await size('', '1400px')
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    await size('300px', '600px')
    expect(scrolls).toBe(1)
    fireEvent.click(toggle())
    await size('', '1400px')
    expect(scrolls).toBe(1)
  })

  it('is never wider than its place', async () => {
    vi.stubGlobal('innerHeight', 3000)
    open(3)
    await drawn(3)
    fireEvent.click(toggle())
    await size('700px', '1400px')
  })

  it('follows the height of the window, and shows the next page whole too', async () => {
    open(3)
    await drawn(3)
    fireEvent.click(toggle())
    await size('300px', '600px')
    vi.stubGlobal('innerHeight', 468)
    fireEvent(window, new Event('resize'))
    await size('200px', '400px')
    // The browser may have moved the page to fill the new window
    expect(scrolls).toBe(2)
    fireEvent.click(button(texts.nextPage))
    await drawn(4)
    await size('200px', '400px')
    expect(scrolls).toBe(3)
  })

  it('still zooms, and begins with the whole page', async () => {
    open(3)
    await drawn(3)
    fireEvent.click(button(texts.zoomIn))
    fireEvent.click(toggle())
    await size('300px', '600px')
    expect(button(texts.zoomOut).disabled).toBe(true)
    fireEvent.click(button(texts.zoomIn))
    expect(button(texts.zoomOut).disabled).toBe(false)
    expect(canvases()[0].style.width).toBe('150%')
    // The sharp drawing after the zoom does not move the screen
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)))
    await size('300px', '600px')
    expect(scrolls).toBe(1)
  })

  it('is remembered on this device, as one mark without a book', async () => {
    open(3)
    fireEvent.click(toggle())
    cleanup()
    open(5)
    await drawn(5)
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    await size('300px', '600px')
    expect({ ...localStorage }).toEqual({ 'reader-whole-page': '1' })
    fireEvent.click(toggle())
    expect(localStorage).toHaveLength(0)
  })

  it('works when the device keeps nothing', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    open(3)
    await drawn(3)
    fireEvent.click(toggle())
    await size('300px', '600px')
  })

  it('does nothing on a phone, also when it was chosen before', async () => {
    chooseWholePage(true)
    computer = false
    open(3)
    await drawn(3)
    await size('', '1400px')
    expect(scrolls).toBe(0)
  })
})

const refused = (status: number, reason: string) => () => Response.json({ reason }, { status })
const toLogin = () =>
  Object.defineProperties(new Response('<html>'), {
    redirected: { value: true },
    url: { value: 'http://localhost/login' },
  })

describe('BookReader, failures', () => {
  /** Page 1 is shown, then the server refuses and the user jumps to a page that is not loaded yet */
  async function jumpInto(answer: () => Response) {
    open()
    await drawn(1)
    await settle()
    const canvas = canvases()[0]
    refusal = answer
    go('8')
    await settle()
    return canvas
  }
  const go = (value: string) => {
    fireEvent.change(screen.getByLabelText(texts.goTo), { target: { value } })
    fireEvent.click(button(texts.readerExtra.go))
  }

  it.each([
    ['the login when the session ended', toLogin, '/login?expired=1'],
    ['the 403 page for a book that is not allowed', refused(403, 'forbidden'), '/403'],
  ])('goes to %s', async (_case, answer, address) => {
    const canvas = await jumpInto(answer)
    expect(browser.replacePage).toHaveBeenCalledWith(address)
    expect(canvases()).toEqual([])
    expect(canvas.width).toBe(0)
  })

  it.each([
    ['a hidden edition', refused(403, 'hidden'), texts.hidden],
    ['a replaced file', refused(409, 'updated'), texts.updated],
  ])('removes the page and shows the text of %s', async (_case, answer, text) => {
    const canvas = await jumpInto(answer)
    expect(screen.getByRole('alert').textContent).toBe(text)
    expect(canvases()).toEqual([])
    expect(canvas.width).toBe(0)
    expect(screen.queryByRole('button', { name: texts.nextPage })).toBeNull()
    expect(browser.replacePage).not.toHaveBeenCalled()
  })

  it('loads the page of the book again with the button "open the book"', async () => {
    await jumpInto(refused(409, 'updated'))
    fireEvent.click(button(texts.openBook))
    expect(browser.reloadPage).toHaveBeenCalledOnce()
  })

  it('stays in the book when the storage fails', async () => {
    await jumpInto(refused(503, 'storage'))
    expect(screen.getByRole('alert').textContent).toBe(texts.openFailed)
    refusal = null
    fireEvent.click(button(texts.retry))
    await drawn(8)
  })

  it('stays in the book without a connection', async () => {
    hold = true
    open()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no connection')))
    go('8')
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(texts.pageFailed)
    expect(button(texts.retry)).toBeTruthy()
    expect(button(texts.nextPage).disabled).toBe(false)
  })

  it('also ends when a page ahead is refused', async () => {
    hold = true
    open()
    requests[0].answer()
    await drawn(1)
    requests[1].answer(Response.json({ reason: 'updated' }, { status: 409 }))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(texts.updated)
    expect(canvases()).toEqual([])
  })
})

describe('BookReader, a session that ended elsewhere', () => {
  const back = (persisted: boolean) =>
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })))

  it('asks again when the page comes back from the memory of the browser', async () => {
    open()
    await drawn(1)
    back(false)
    expect(checks).toEqual([])
    back(true)
    await settle()
    expect(checks).toEqual(['HEAD'])
    await drawn(1)
    refusal = toLogin
    back(true)
    await settle()
    expect(browser.replacePage).toHaveBeenCalledWith('/login?expired=1')
    expect(canvases()).toEqual([])
  })

  it('asks when the tab is seen again, and reads why the page is refused', async () => {
    open()
    await drawn(1)
    refusal = refused(403, 'hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
    expect(checks).toEqual(['HEAD', 'GET'])
    expect(screen.getByRole('alert').textContent).toBe(texts.hidden)
  })

  it('asks one second after a logout in another tab', async () => {
    open()
    await drawn(1)
    refusal = toLogin
    render(<LogoutButton />)
    fireEvent.submit(button(messages.navigation.logout).closest('form')!)
    expect(browser.replacePage).not.toHaveBeenCalled()
    await waitFor(() => expect(browser.replacePage).toHaveBeenCalledWith('/login?expired=1'), { timeout: 3000 })
  })
  it('asks again after a logout that was slow: the server still gave the page to the first question', async () => {
    open()
    await drawn(1)
    render(<LogoutButton />)
    fireEvent.submit(button(messages.navigation.logout).closest('form')!)
    await waitFor(() => expect(checks).toEqual(['HEAD']), { timeout: 3000 })
    expect(browser.replacePage).not.toHaveBeenCalled()
    refusal = toLogin
    await waitFor(() => expect(browser.replacePage).toHaveBeenCalledWith('/login?expired=1'), { timeout: 7000 })
    expect(canvases()).toHaveLength(0)
  }, 15_000)
})

describe('BookReader, the last page', () => {
  const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))

  it('is saved 2 seconds after it is shown, and a failure is silent', async () => {
    open(4, 10, 'edition-1')
    await drawn(4)
    await wait(1000)
    expect(saved).toEqual([])
    await waitFor(() => expect(saved).toHaveLength(1), { timeout: 3000 })
    expect(saved.map(({ url, init }) => [url, init.body, init.keepalive])).toEqual([
      ['/api/books/editions/edition-1/position', '{"fileId":"file-1","page":4}', true],
    ])
    expect(screen.queryByRole('alert')).toBeNull()
  }, 10_000)

  it('is saved at once when the page of the site is left', async () => {
    open(4, 10, 'edition-1')
    await drawn(4)
    await settle()
    fireEvent(window, new Event('pagehide'))
    fireEvent(window, new Event('pagehide'))
    expect(saved).toHaveLength(1)
  })

  it('is not saved for the view of one file', async () => {
    open(4)
    await drawn(4)
    await settle()
    fireEvent(window, new Event('pagehide'))
    expect(saved).toEqual([])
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
