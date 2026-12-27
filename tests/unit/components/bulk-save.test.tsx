// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ANSWER_AFTER, post } from '@/components/bulk-save/post'
import { useBulkSave, type BulkResult } from '@/components/bulk-save/use-bulk-save'
import type { Outcome } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

type Values = Record<string, number | null>
type Answer = Outcome<BulkResult<number | null, { refused: number }>> | null
const fetchMock = vi.fn<typeof fetch>()
const assign = vi.fn()
beforeEach(() => {
  fetchMock.mockReset()
  assign.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('location', { assign })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const json = (body: unknown, status = 200) => Response.json(body, { status })
const saved = (values: Values, refused = 0): Answer => ({ success: true, data: { saved: true, values, refused } })

describe('post', () => {
  it('sends JSON and gives the answer, also a refusal with status 403', async () => {
    fetchMock.mockResolvedValueOnce(json(saved({ a: 1 }))).mockResolvedValueOnce(json({ success: false, error: 'auth.actionForbidden' }, 403))
    expect(await post('/api/x', { a: 1 })).toEqual(saved({ a: 1 }))
    expect(await post('/api/x', {})).toEqual({ success: false, error: 'auth.actionForbidden' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/x')
    expect(init).toMatchObject({ method: 'POST', body: '{"a":1}', headers: { 'Content-Type': 'application/json' }, redirect: 'manual' })
  })

  it.each([
    ['a server error', () => new Response('error', { status: 500 })],
    ['a server error with JSON that looks like a success', () => json(saved({}), 503)],
    ['a page instead of JSON', () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } })],
    ['an answer that broke off', () => new Response('{"success":tr', { headers: { 'content-type': 'application/json' } })],
    ['JSON of something else', () => json({ message: 'too large' }, 413)],
    ['JSON without content', () => json(null)],
  ])('knows nothing after %s', async (_, response) => {
    fetchMock.mockResolvedValue(response())
    expect(await post('/api/x', {})).toBeNull()
  })

  it('knows nothing when there is no connection', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await post('/api/x', {})).toBeNull()
  })

  it('stops waiting after 20 seconds', async () => {
    const time = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(time.signal)
    fetchMock.mockImplementation((_, init) => new Promise((_resolve, reject) => {
      init!.signal!.addEventListener('abort', () => reject(new DOMException('time', 'TimeoutError')))
    }))
    const waiting = post('/api/x', {})
    expect(timeout).toHaveBeenCalledWith(20_000)
    expect(NO_ANSWER_AFTER).toBe(20_000)
    time.abort()
    expect(await waiting).toBeNull()
  })

  it('opens the login page when the session has ended', async () => {
    fetchMock.mockResolvedValue({ type: 'opaqueredirect', status: 0 } as Response)
    expect(await post('/api/x', {})).toBeNull()
    expect(assign).toHaveBeenCalledExactlyOnceWith('/login?expired=1')
  })
})

const send = vi.fn<(input: { choices: unknown[]; confirmed: string[] }) => Promise<Answer>>()
beforeEach(() => void send.mockReset())

function Page({ rows }: { rows: Values }) {
  const form = useBulkSave<number | null, { refused: number }>(rows, send)
  return (
    <>
      {Object.keys(rows).map((id) => (
        <div key={id}>
          <button onClick={() => form.choose({ [id]: 5 })}>{`${id}=5`}</button>
          <button onClick={() => form.choose({ [id]: 6 })}>{`${id}=6`}</button>
          <button onClick={() => form.drop(id)}>{`drop ${id}`}</button>
          <p>{`${id}: chosen ${form.valueOf(id)}, saved ${form.savedOf(id)}`}</p>
        </div>
      ))}
      <button onClick={form.save}>save</button>
      <button onClick={form.confirm}>confirm</button>
      <button onClick={form.back}>back</button>
      <p data-testid="state">
        {[form.pending && 'pending', form.changed && 'changed', form.notice?.kind,
          form.notice?.kind === 'error' && form.notice.error, ...form.groups.map((g) => `warning ${g.student?.id}`)]
          .filter(Boolean).join(' ')}
      </p>
    </>
  )
}
const tap = async (...names: string[]) => {
  for (const name of names) await act(async () => void fireEvent.click(screen.getByText(name)))
}
const state = () => screen.getByTestId('state').textContent
const choice = (id: string, value: number | null, ...seen: (number | null)[]) => ({ id, value, seen })
const group = (id: string): WarningGroup => ({
  student: { id, name: id }, warnings: [{ code: 'W26', params: {} }], fingerprint: `print-${id}`,
})
const open = (rows: Values = { a: null, b: null }) => render(<Page rows={rows} />)

describe('useBulkSave', () => {
  it('sends the changed rows together, and says "saved" only after the answer', async () => {
    let finish = (_: Answer) => {}
    send.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    open({ a: null, b: null, c: 1 })
    expect(state()).toBe('')
    await tap('a=5', 'b=6')
    expect(state()).toBe('changed')
    await tap('save')
    expect(state()).toBe('pending changed')
    expect(send).toHaveBeenCalledExactlyOnceWith({ choices: [choice('a', 5, null), choice('b', 6, null)], confirmed: [] })
    expect(screen.getByText('a: chosen 5, saved null')).toBeTruthy()
    await act(async () => finish(saved({ a: 5, b: 6, c: 2 })))
    expect(state()).toBe('saved')
    expect(screen.getByText('a: chosen 5, saved 5')).toBeTruthy()
    expect(screen.getByText('c: chosen 2, saved 2')).toBeTruthy() // Of another person
  })

  it('sends once for two taps before the next render', async () => {
    send.mockResolvedValue(saved({ a: 5, b: null }))
    open()
    await tap('a=5')
    await act(async () => {
      const button = screen.getByText('save')
      button.click()
      button.click()
    })
    expect(send).toHaveBeenCalledOnce()
  })

  it('sends nothing without a change', async () => {
    open()
    await tap('save')
    expect(send).not.toHaveBeenCalled()
  })

  it('no longer says "saved" after the next choice', async () => {
    send.mockResolvedValue(saved({ a: 5, b: null }))
    open()
    await tap('a=5', 'save', 'b=5')
    expect(state()).toBe('changed')
  })

  it.each([['no answer', () => Promise.resolve(null)], ['an exception', () => Promise.reject(new Error('x'))]])(
    'keeps the choices after %s, and sends them again',
    async (_, answer) => {
      send.mockImplementationOnce(answer).mockResolvedValueOnce(saved({ a: 5, b: null }))
      open()
      await tap('a=5', 'save')
      expect(state()).toBe('changed error bulk.noAnswer')
      expect(screen.getByText('a: chosen 5, saved null')).toBeTruthy()
      await tap('save')
      expect(send).toHaveBeenLastCalledWith({ choices: [choice('a', 5, null, 5)], confirmed: [] })
      expect(state()).toBe('saved')
    }
  )

  it('keeps the choices after a refusal, and shows its text', async () => {
    send.mockResolvedValue({ success: false, error: 'academics.staleData' })
    open()
    await tap('a=5', 'save')
    expect(state()).toBe('changed error academics.staleData')
  })

  it('shows a conflict with what is saved, and the next save wins', async () => {
    send.mockResolvedValueOnce({ success: true, data: { saved: false, conflicts: [{ id: 'a', value: 6 }] } })
      .mockResolvedValueOnce(saved({ a: 5, b: null }))
    open()
    await tap('a=5', 'save')
    expect(state()).toBe('changed conflict')
    expect(screen.getByText('a: chosen 5, saved 6')).toBeTruthy()
    await tap('save')
    expect(send).toHaveBeenLastCalledWith({ choices: [choice('a', 5, 6)], confirmed: [] })
    expect(state()).toBe('saved')
  })

  it('goes back from a warning with the choices, and saves nothing', async () => {
    send.mockResolvedValue({ success: false, warnings: [group('a')] })
    open()
    await tap('a=5', 'save')
    expect(state()).toBe('changed warning a')
    await tap('back')
    expect(state()).toBe('changed')
    expect(send).toHaveBeenCalledOnce()
  })

  it('takes one row out of a warning and confirms the others', async () => {
    send.mockResolvedValueOnce({ success: false, warnings: [group('a'), group('b')] })
      .mockResolvedValueOnce(saved({ b: 6 }))
    open()
    await tap('a=5', 'b=6', 'save', 'drop a')
    expect(state()).toBe('changed warning b')
    await tap('confirm')
    expect(send).toHaveBeenLastCalledWith({ choices: [choice('b', 6, null)], confirmed: ['print-b'] })
    expect(state()).toBe('saved')
    expect(screen.getByText('a: chosen null, saved null')).toBeTruthy()
  })

  it('says that nothing was saved when the last row with a warning is taken out', async () => {
    send.mockResolvedValueOnce({ success: false, warnings: [group('a')] })
      .mockResolvedValueOnce({ success: false, warnings: [{ ...group('b'), student: null }, group('b')] })
    open()
    await tap('a=5', 'b=6', 'save', 'drop a')
    expect(state()).toBe('changed error warning.nothingSaved')
    // Without any choice left, a warning about all of them has no meaning
    await tap('save', 'drop b')
    expect(state()).toBe('error warning.nothingSaved')
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('keeps a choice that was made during the request', async () => {
    let finish = (_: Answer) => {}
    send.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    open()
    await tap('a=5', 'save', 'a=6')
    await act(async () => finish(saved({ a: 5, b: null })))
    expect(state()).toBe('changed saved')
    expect(screen.getByText('a: chosen 6, saved 5')).toBeTruthy()
  })

  it('takes in rows that appear later, and keeps the choices of the others', async () => {
    const page = open()
    await tap('a=5')
    page.rerender(<Page rows={{ a: 9, b: null, c: 1 }} />)
    expect(screen.getByText('a: chosen 5, saved null')).toBeTruthy()
    expect(screen.getByText('c: chosen 1, saved 1')).toBeTruthy()
    await tap('c=6')
    send.mockResolvedValue(saved({ a: 5, b: null, c: 6 }))
    await tap('save')
    expect(send).toHaveBeenCalledWith({ choices: [choice('a', 5, null), choice('c', 6, 1)], confirmed: [] })
  })
})
