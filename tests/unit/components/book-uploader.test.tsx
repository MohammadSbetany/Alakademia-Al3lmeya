// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelBookUpload, startBookUpload } from '@/app/actions/books'
import { BookUploader } from '@/components/books/BookUploader'
import { NOTHING_MOVES } from '@/components/books/upload-job'
import { MAX_FILE_BYTES } from '@/lib/books/form-rules'
import { messages } from '@/lib/i18n'

vi.mock('@/app/actions/books', () => ({ startBookUpload: vi.fn(), cancelBookUpload: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.books

/** Stands for the browser: each request waits until the test answers it */
class FakeRequest {
  static sent: FakeRequest[] = []
  upload: { onprogress?: (event: { loaded: number }) => void } = {}
  onloadend: () => void = () => {}
  method = ''
  url = ''
  body?: Blob
  status = 0
  responseURL = ''
  responseText = ''
  done = false
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  send(body?: Blob) {
    this.body = body
    FakeRequest.sent.push(this)
  }
  abort() {
    this.end(0, '')
  }
  end(status: number, body: unknown, responseURL = this.url) {
    if (this.done) return
    this.done = true
    Object.assign(this, { status, responseURL, responseText: typeof body === 'string' ? body : JSON.stringify(body) })
    this.onloadend()
  }
}

const ready = vi.fn()
const last = () => FakeRequest.sent.at(-1)!
const answer = (status: number, body: unknown, url?: string) => act(async () => last().end(status, body, url))
const later = (time: number) => act(async () => void (await vi.advanceTimersByTimeAsync(time)))
const ok = (data: unknown = null) => ({ success: true, data })

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('XMLHttpRequest', FakeRequest)
  FakeRequest.sent = []
  ready.mockReset()
  vi.mocked(startBookUpload).mockReset().mockResolvedValue({ success: true, data: { uploadId: 'u1', partBytes: 4 } })
  vi.mocked(cancelBookUpload).mockReset().mockResolvedValue({ success: true, data: null })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const show = () =>
  render(<BookUploader subjectId="s1" choices={[{ key: 'first', label: texts.upload }]} onReady={ready} />)
const choose = async (file: File) => {
  await act(async () => void fireEvent.change(screen.getByLabelText(texts.upload), { target: { files: [file] } }))
}
/** 10 bytes: three parts of 4 */
const book = () => new File(['%PDF-12345'], 'كتاب.pdf', { type: 'application/pdf' })

describe('before the upload', () => {
  it.each([
    ['not a PDF name', new File(['x'], 'book.docx'), texts.notPdf],
    ['empty', new File([], 'book.pdf'), texts.damaged],
    ['too large', Object.defineProperty(book(), 'size', { value: MAX_FILE_BYTES + 1 }), texts.tooLarge],
  ])('refuses a file: %s', async (_name, file, text) => {
    show()
    await choose(file)
    expect(screen.getByRole('alert').textContent).toBe(text)
    expect(startBookUpload).not.toHaveBeenCalled()
  })

  it('shows the answer of the action, and takes another file', async () => {
    vi.mocked(startBookUpload).mockResolvedValueOnce({ success: false, error: 'books.tooLarge' })
    show()
    await choose(book())
    expect(screen.getByRole('alert').textContent).toBe(texts.tooLarge)
    await choose(book())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(last().url).toBe('/api/books/uploads/u1/parts/1')
  })
})

describe('the upload', () => {
  it('sends the parts one after the other, checks until all pages are ready, and reports the upload', async () => {
    show()
    await choose(book())
    screen.getByText(texts.uploading)
    screen.getByRole('button', { name: texts.cancelUpload })
    await act(async () => last().upload.onprogress!({ loaded: 3 }))
    screen.getByText('30%')
    await answer(200, ok())
    await answer(200, ok())
    expect(last().url).toBe('/api/books/uploads/u1/parts/3')
    expect(last().body!.size).toBe(2)
    await answer(200, ok())
    expect(last().url).toBe('/api/books/uploads/u1/check')
    screen.getByText(texts.checking)
    await answer(200, ok({ pageCount: 4, pagesReady: 1 }))
    screen.getByText('25%')
    await answer(200, ok({ pageCount: 4, pagesReady: 4 }))
    expect(ready).toHaveBeenCalledExactlyOnceWith('u1', 'first')
    expect(screen.queryByText(texts.checking)).toBeNull()
  })

  it('sends a lost part again after 1, 2, 4 seconds, and at once when the connection is back', async () => {
    show()
    await choose(book())
    await answer(200, ok())
    for (const wait of [1000, 2000, 4000]) {
      const count = FakeRequest.sent.length
      await answer(0, '')
      screen.getByText(texts.offline)
      await later(wait - 1)
      expect(FakeRequest.sent).toHaveLength(count)
      await later(1)
      expect(last().url).toBe('/api/books/uploads/u1/parts/2') // Never from the beginning
    }
    await answer(0, '')
    await act(async () => void window.dispatchEvent(new Event('online')))
    expect(FakeRequest.sent).toHaveLength(6)
    await answer(200, ok())
    expect(screen.queryByText(texts.offline)).toBeNull()
    expect(startBookUpload).toHaveBeenCalledTimes(1)
  })

  it('stops the running request as soon as the browser is offline, and waits at most 30 seconds', async () => {
    show()
    await choose(book())
    await act(async () => void window.dispatchEvent(new Event('offline')))
    screen.getByText(texts.offline)
    for (let i = 0; i < 6; i++) {
      await later(30_000)
      await answer(0, '')
    }
    const count = FakeRequest.sent.length
    await later(30_000)
    expect(FakeRequest.sent).toHaveLength(count + 1)
  })

  it('stops a request that a dead connection swallows, but not a slow one', async () => {
    show()
    await choose(book())
    for (const loaded of [1, 2, 3]) {
      await later(NOTHING_MOVES - 1)
      await act(async () => last().upload.onprogress!({ loaded }))
    }
    expect(FakeRequest.sent).toHaveLength(1)
    await later(NOTHING_MOVES)
    screen.getByText(texts.offline)
    await later(1000)
    expect(FakeRequest.sent).toHaveLength(2)
    expect(last().url).toBe('/api/books/uploads/u1/parts/1')
  })

  it('says that the storage failed, and tries the check again', async () => {
    show()
    await choose(new File(['%PDF'], 'a.pdf'))
    await answer(200, ok())
    await answer(503, { success: false, error: 'books.saveFailed' })
    screen.getByText(texts.saveFailed)
    await later(1000)
    expect(last().url).toBe('/api/books/uploads/u1/check')
    await answer(200, ok({ pageCount: 1, pagesReady: 1 }))
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it('goes on after a new login, when the session ended', async () => {
    show()
    await choose(book())
    await answer(200, '<html>', 'http://localhost:3000/login?expired=1')
    screen.getByText(messages.auth.sessionExpired)
    const link = screen.getByRole('link', { name: texts.admin.openLogin })
    expect(link.getAttribute('target')).toBe('_blank')
    await later(60_000)
    expect(FakeRequest.sent).toHaveLength(1) // Not by itself
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: texts.admin.continueUpload })))
    expect(last().url).toBe('/api/books/uploads/u1/parts/1')
    await answer(200, ok())
    expect(screen.queryByText(messages.auth.sessionExpired)).toBeNull()
    expect(last().url).toBe('/api/books/uploads/u1/parts/2')
  })

  it.each([
    ['a wrong content', 'books.notPdf', texts.notPdf],
    ['no right', 'auth.actionForbidden', messages.auth.actionForbidden],
  ])('ends with the message for %s, and takes another file', async (_name, error, text) => {
    show()
    await choose(book())
    await answer(200, { success: false, error })
    expect(screen.getByRole('alert').textContent).toBe(text)
    screen.getByLabelText(texts.upload)
    expect(ready).not.toHaveBeenCalled()
  })

  it.each([
    ['a damaged file', 'books.damaged', texts.damaged],
    ['a password', 'books.password', texts.password],
  ])('shows what the check found: %s', async (_name, error, text) => {
    show()
    await choose(new File(['%PDF'], 'a.pdf'))
    await answer(200, ok())
    await answer(200, { success: false, error })
    expect(screen.getByRole('alert').textContent).toBe(text)
    expect(cancelBookUpload).not.toHaveBeenCalled()
  })

  it('cancels: stops the request, removes the upload and sends nothing more', async () => {
    show()
    await choose(book())
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: texts.cancelUpload })))
    expect(last().done).toBe(true)
    expect(cancelBookUpload).toHaveBeenCalledExactlyOnceWith({ uploadId: 'u1' })
    await later(60_000)
    expect(FakeRequest.sent).toHaveLength(1)
    screen.getByLabelText(texts.upload)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks before the page is left, and before a link, only while it runs', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    show()
    const leaving = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(leaving()).toBe(false)
    await choose(book())
    expect(leaving()).toBe(true)
    const link = document.body.appendChild(Object.assign(document.createElement('a'), { href: '/admin/books' }))
    expect(fireEvent.click(link)).toBe(false)
    expect(ask).toHaveBeenCalledWith(texts.admin.leave)
    link.remove()
    ask.mockRestore()
  })
})
