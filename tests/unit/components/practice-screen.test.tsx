// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PracticeScreen, RETRY_AFTER } from '@/components/practice/PracticeScreen'
import { messages } from '@/lib/i18n'

const router = { replace: vi.fn(), refresh: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const t = messages.examTaking
const offline = messages.questionBank.connectionLost
const questions = [1, 2].map((place) => ({
  place, text: `السؤال رقم ${place} في الفحص`, chosen: null,
  options: [1, 2, 3, 4].map((key) => ({ key, text: `خيار ${key}` })),
}))

type Sent = { answers: [number, number][]; submit: boolean }
const fetched = vi.fn()
const sent = (call: number): Sent => JSON.parse(fetched.mock.calls[call][1].body)
const json = (body: object, status = 200) => Response.json(body, { status })
const OPEN = () => json({ success: true, data: { state: 'OPEN' } })
const fail = (error: string, params?: Record<string, string>) => json({ success: false, error, params })

beforeEach(() => {
  vi.clearAllMocks()
  fetched.mockReset()
  vi.stubGlobal('fetch', fetched)
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = () => render(<PracticeScreen id="p" questions={questions} />)
const choose = (option: number) => act(async () => void fireEvent.click(screen.getByRole('radio', { name: new RegExp(`خيار ${option}`) })))
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
const state = () => document.querySelector('[data-save-state]')!.textContent
const confirmSubmit = async () => {
  await press(t.submit)
  await act(async () => void fireEvent.click(screen.getAllByRole('button', { name: t.submit }).at(-1)!))
}

describe('saving', () => {
  it('saves a choice at once, keeps a lost one and sends it with the next', async () => {
    let answer: (response: Response) => void = () => {}
    fetched.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    open()
    await choose(1)
    expect(state()).toBe(t.saving)
    expect(fetched.mock.calls[0][0]).toBe('/api/practice-exams/p/answers')
    expect(fetched.mock.calls[0][1].redirect).toBe('manual')
    await act(async () => answer(OPEN()))
    expect(state()).toContain(t.saved)

    fetched.mockRejectedValueOnce(new TypeError('offline')).mockImplementation(async () => OPEN())
    await press(t.next)
    await choose(2)
    expect(state()).toBe(offline)
    expect(sent(1).answers).toEqual([[2, 2]])
    await press(t.previous)
    await choose(3)
    expect(sent(2)).toEqual({ answers: [[1, 3], [2, 2]], submit: false })
    expect(state()).toContain(t.saved)
  })

  it('sends a lost choice again after a few seconds, without a next one', async () => {
    vi.useFakeTimers()
    fetched.mockRejectedValueOnce(new TypeError('offline')).mockImplementation(async () => OPEN())
    open()
    await choose(1)
    expect(state()).toBe(offline)
    await act(() => vi.advanceTimersByTimeAsync(RETRY_AFTER))
    expect(sent(1)).toEqual({ answers: [[1, 1]], submit: false })
    expect(state()).toContain(t.saved)
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(fetched).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it('submits all choices of the page, after it says how many have no answer', async () => {
    fetched.mockImplementation(async () => OPEN())
    open()
    await choose(1)
    fetched.mockRejectedValueOnce(new TypeError('offline'))
    await confirmSubmit()
    expect(screen.getByText('أسئلة بلا إجابة. عددها: 1')).toBeTruthy()
    expect(screen.getByText(t.submitFailed)).toBeTruthy()
    expect(router.replace).not.toHaveBeenCalled()

    fetched.mockResolvedValueOnce(json({ success: true, data: { state: 'SUBMITTED' } }))
    await act(async () => void fireEvent.click(screen.getAllByRole('button', { name: t.submit }).at(-1)!))
    expect(sent(2)).toEqual({ answers: [[1, 1]], submit: true })
    expect(router.replace).toHaveBeenCalledWith('/student/practice/p/result')
  })

  it.each([
    ['practice.over', undefined, messages.practice.over, true],
    [
      'practice.openExam', { exam: 'امتحان نصفي', date: '28 كانون الأول 2026', time: '10:00' },
      'لديك امتحان مفتوح في هذه المادة: امتحان نصفي. يعود التدريب بتاريخ 28 كانون الأول 2026 في 10:00', true,
    ],
    ['academics.staleData', undefined, messages.academics.staleData, false],
    ['auth.actionForbidden', undefined, messages.auth.actionForbidden, false],
  ])('removes the questions after %s', async (error, params, text, refreshes) => {
    fetched.mockImplementation(async () => fail(error, params))
    open()
    await choose(1)
    expect(screen.getByRole('alert').textContent).toContain(text)
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByText(questions[0].text)).toBeNull()
    expect(router.refresh).toHaveBeenCalledTimes(refreshes ? 1 : 0)
  })

  it('goes to the login after a redirect', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    fetched.mockResolvedValueOnce({ type: 'opaqueredirect', status: 0 })
    open()
    await choose(1)
    expect(assign).toHaveBeenCalledWith('/login?expired=1')
  })
})

it('loads the second font before the connection can be lost (3.1)', () => {
  const load = vi.fn(async () => [])
  Object.defineProperty(document, 'fonts', { value: { load }, configurable: true })
  open()
  expect(load).not.toHaveBeenCalled()
  cleanup()
  // It is not the question on the screen
  render(<PracticeScreen id="p" questions={[questions[0], { ...questions[1], text: '\uFDFB' }]} />)
  expect(load).toHaveBeenCalledOnce()
  Reflect.deleteProperty(document, 'fonts')
})
