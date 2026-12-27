// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnswersFile } from '@/components/ready-results/AnswersFile'
import { messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.readyResults
const NAME = 'الفقه - امتحان نصفي - 2026-2027.pdf'

// pdfjs: a file of 5 pages, which says what is drawn
const pdf = vi.hoisted(() => ({ broken: false, closed: 0, drawn: [] as { page: number; canvas: HTMLCanvasElement }[], cancelled: [] as number[] }))
vi.mock('@/components/books/pdf', () => ({
  createPdfEngine: async () => ({
    open: () => ({
      count: pdf.broken ? Promise.reject(new Error('broken')) : Promise.resolve(5),
      pageAt: async (page: number) => ({
        width: 595, height: 842,
        render: (canvas: HTMLCanvasElement) => {
          pdf.drawn.push({ page, canvas })
          return { done: Promise.resolve(), cancel: () => pdf.cancelled.push(page) }
        },
      }),
      destroy: () => { pdf.closed++ },
    }),
    destroy: () => {},
  }),
}))
const replacePage = vi.hoisted(() => vi.fn())
vi.mock('@/components/books/navigate', () => ({ replacePage }))
const saveFile = vi.hoisted(() => vi.fn())
vi.mock('@/components/share/share', async (original) => ({ ...(await original<object>()), saveFile }))

/** Which pages are near the screen */
let scrollTo: (near: number[]) => Promise<void>
let requests: { url: string; signal: AbortSignal; answer: (response: Response | Error) => Promise<void> }[]

beforeEach(() => {
  requests = []
  Object.assign(pdf, { broken: false, closed: 0, drawn: [], cancelled: [] })
  replacePage.mockReset()
  saveFile.mockReset()
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) =>
    new Promise((resolve, reject) => {
      const answer = (response: Response | Error) => act(async () => { if (response instanceof Error) reject(response); else resolve(response) })
      requests.push({ url, signal, answer })
    }))
  const watched = new Map<Element, IntersectionObserverCallback>()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly callback: IntersectionObserverCallback) {}
    observe(element: Element) { watched.set(element, this.callback) }
    disconnect() {}
  })
  scrollTo = (near) => act(async () => {
    screen.getAllByRole('img').forEach((canvas, i) =>
      watched.get(canvas)!([{ isIntersecting: near.includes(i + 1) }] as IntersectionObserverEntry[], null as never))
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const file = (mark = 'one') => <AnswersFile examId="exam-1" mark={mark} name={NAME} />
const pdfAnswer = () => new Response(new Uint8Array([37, 80, 68, 70]), { headers: { 'Content-Type': 'application/pdf' } })
const spoken = () => screen.getAllByRole('status').map((element) => element.textContent).filter(Boolean)
const button = (name: string) => screen.queryByRole('button', { name })
const tap = (name: string) => act(async () => { fireEvent.click(button(name)!) })
async function opened(navigator: object = {}) {
  vi.stubGlobal('navigator', navigator)
  const view = render(file())
  await requests[0].answer(pdfAnswer())
  return view
}

it('says that the file is being made, loads it once, and then shows it with its buttons (4.11)', async () => {
  const view = render(file())
  expect(spoken()).toEqual([texts.answersLoading])
  expect([button(texts.share), button(texts.download)]).toEqual([null, null])
  await requests[0].answer(pdfAnswer())
  view.rerender(file())
  expect(requests.map(({ url }) => url)).toEqual(['/api/ready-results/exam-1/answers'])
  expect(spoken()).toEqual([])
  expect(screen.getAllByRole('img').map((page) => page.getAttribute('aria-label'))[4]).toBe('صفحة 5 من 5')
  await tap(texts.download)
  expect([saveFile.mock.calls[0][0].name, saveFile.mock.calls[0][0].size]).toEqual([NAME, 4])
})

it('draws only the pages near the screen, and gives their memory back (4.12)', async () => {
  await opened()
  expect(pdf.drawn).toEqual([])
  await scrollTo([1, 2])
  expect(pdf.drawn.map(({ page }) => page)).toEqual([1, 2])
  const { canvas } = pdf.drawn[0]
  expect(canvas.dir).toBe('ltr')
  await scrollTo([2, 3])
  expect(pdf.drawn.map(({ page }) => page)).toEqual([1, 2, 3])
  expect([pdf.cancelled, canvas.width, canvas.height]).toEqual([[1], 0, 0])
  cleanup()
  expect(pdf.closed).toBe(1)
})

describe('sharing', () => {
  it('gives the window only the file, directly in the tap (4.13)', async () => {
    const share = vi.fn(async (_: ShareData) => {})
    await opened({ canShare: () => true, share })
    fireEvent.click(button(texts.share)!)
    expect(share).toHaveBeenCalledTimes(1) // Nothing was waited for
    await act(async () => {})
    const [data] = share.mock.calls[0]
    expect(Object.keys(data)).toEqual(['files'])
    expect(data.files!.map(({ name, type, size }) => [name, type, size])).toEqual([[NAME, 'application/pdf', 4]])
    expect([spoken(), saveFile.mock.calls]).toEqual([[], []])
  })

  it('shows and saves nothing when the window is closed (3.11)', async () => {
    await opened({ canShare: () => true, share: async () => { throw new DOMException('', 'AbortError') } })
    await tap(texts.share)
    expect([spoken(), saveFile.mock.calls]).toEqual([[], []])
  })

  it.each([
    ['there is no window, for example without HTTPS', {}],
    ['the browser takes no files', { canShare: () => false, share: async () => {} }],
    ['the window fails', { canShare: () => true, share: async () => { throw new DOMException('', 'NotAllowedError') } }],
  ])('saves the file and says how to go on when %s (4.14)', async (_, navigator) => {
    await opened(navigator)
    await tap(texts.share)
    expect(saveFile.mock.calls.map(([saved]) => saved.name)).toEqual([NAME])
    expect(spoken()).toEqual([texts.downloaded])
  })
})

describe('a failure', () => {
  const refused = (status: number, text: string) => new Response(text, { status, headers: { 'Content-Type': 'text/plain' } })

  it.each([
    ['no connection', new TypeError('offline'), texts.answersFailed],
    ['too many files at once', refused(503, texts.answersFailed), texts.answersFailed],
    ['an error of the server without an Arabic text', refused(500, 'Internal Server Error'), texts.answersFailed],
    ['an unknown sign', refused(422, 'رمز غير معروف في السؤال رقم 3'), 'رمز غير معروف في السؤال رقم 3'],
  ])('is shown, and can be tried again: %s (4.15)', async (_, answer, text) => {
    render(file())
    await requests[0].answer(answer)
    expect(screen.getByRole('alert').textContent).toBe(text)
    expect([button(texts.share), button(texts.download)]).toEqual([null, null])
    await tap(texts.retry)
    expect(spoken()).toEqual([texts.answersLoading])
    expect(document.activeElement).not.toBe(document.body)
    await requests[1].answer(pdfAnswer())
    expect(button(texts.share)).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('of the preview keeps the file and its buttons', async () => {
    pdf.broken = true
    await opened()
    expect(screen.getByRole('alert').textContent).toBe(texts.answersFailed)
    expect([button(texts.share), button(texts.download), button(texts.retry)]).not.toContain(null)
  })
})

it('takes an old file away before the new one is loaded (5.3)', async () => {
  const view = await opened()
  view.rerender(file('two'))
  expect([button(texts.share), screen.queryAllByRole('img')]).toEqual([null, []])
  expect(requests).toHaveLength(2)
  // The answer for a page that is gone is not waited for, so the server can stop it
  view.rerender(file('three'))
  expect(requests.map(({ signal }) => signal.aborted)).toEqual([true, true, false])
  await requests[1].answer(pdfAnswer())
  expect(button(texts.share)).toBeNull()
})

it('goes to the login when the session has ended, and shows nothing (6.6)', async () => {
  render(file())
  const login = Object.defineProperties(new Response('<html>'), {
    redirected: { value: true }, url: { value: 'http://localhost/login?expired=1' },
  })
  await requests[0].answer(login)
  expect(replacePage.mock.calls).toEqual([['http://localhost/login?expired=1']])
  expect(button(texts.share)).toBeNull()
})
