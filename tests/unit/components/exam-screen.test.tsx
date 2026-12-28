// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AttemptState } from '@/lib/exams/attempts'
import { EndedHere } from '@/components/exam-taking/EndedHere'
import { ExamScreen } from '@/components/exam-taking/ExamScreen'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import { fakeServer, question, running, type Request } from '../exam-taking/fake-server'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const replace = vi.fn()
const router = { replace }
vi.mock('next/navigation', () => ({ useRouter: () => router }))
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})

const t = messages.examTaking
const n = messages.examTakingNew
const three = ['a', 'b', 'c'].map((id) => question(id))
const END = '2026-12-27T09:00:00.000Z'
const FROM = '2026-12-28T10:00:00.000Z'
const resultText = fillText(t.resultFrom, { date: formatDate(new Date(FROM)), time: formatTime(new Date(FROM)) })
const ended = (by: 'SUBMITTED' | 'TIME' | 'REPLACED' | 'WITHDRAWN', lost = 0): AttemptState => ({ state: 'ENDED', by, at: END, lost, resultFrom: FROM })

let requests: Request[]
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  replace.mockReset()
  requests = fakeServer()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const last = () => requests.at(-1)!
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const reply = (data: AttemptState) => act(() => last().answer(data))
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const choose = (option: string) => fireEvent.click(screen.getByLabelText(new RegExp(option)))
const saveState = () => document.querySelector('[data-save-state]')!.textContent
const spoken = () => screen.getAllByRole('status').map((element) => element.textContent).filter(Boolean)
const show = () => render(<ExamScreen attemptId="attempt" examId="exam" title="Final" />)
async function open(more: object = {}) {
  show()
  await reply(running({ questions: three, page: 1, answers: [], ...more }))
}

describe('the exam screen', () => {
  it('opens, and offers to try again', async () => {
    show()
    expect(screen.getByText(n.loading)).toBeDefined()
    await act(() => last().fail())
    expect(screen.getByRole('alert').textContent).toContain(n.openFailed)
    press(n.retry)
    await reply(running({ questions: three, page: 1, answers: [['a', 2, 1, 1]] }))
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain(fillText(t.question, { number: 2, count: 3 }))
    expect(document.activeElement).toBe(document.body)
  })

  it('shows the save state, and speaks only of a lost connection and its return', async () => {
    await open()
    expect(saveState()).toContain(t.saved)
    choose('a1')
    expect(saveState()).toBe(t.saving)
    await act(() => last().fail())
    const offline = fillText(t.offline, { count: 1 })
    expect(saveState()).toBe(offline)
    expect(spoken()).toEqual([offline])
    await wait(5_000)
    await reply(running())
    expect(saveState()).toContain(t.saved)
    expect(spoken()).toEqual([t.saved])
    act(() => void window.dispatchEvent(new Event('offline')))
    expect(saveState()).toBe(n.offlineAllSaved)
  })

  it('says once that 10, 5 and 1 minutes remain', async () => {
    await open({ left: 602_000 })
    const said: string[] = []
    for (let second = 0; second < 600; second++) {
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      if (requests.at(-1)!.body.tag) await reply(running({ left: 602_000 - (second + 1) * 1_000 }))
      const now = spoken().join()
      if (now && now !== said.at(-1)) said.push(now)
    }
    expect(said).toEqual([t.left.ten, t.left.five, t.left.one])
    expect(screen.getByRole('timer').textContent).toContain('00:0')
    expect(document.activeElement).toBe(document.body)
  })

  it('has the remaining time in words, which change only with the minute', async () => {
    await open({ left: 121_000 })
    const words = () => within(screen.getByRole('region', { name: n.timeLeft })).getByRole('timer').querySelector('.sr-only')!.textContent
    expect(words()).toBe('دقيقتان')
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(words()).toBe('دقيقة واحدة')
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(words()).toBe(n.lastMinute)
    expect(screen.getByRole('timer').getAttribute('aria-live')).toBe('off')
  })

  it('shows hours', async () => {
    await open({ left: 2 * 3_600_000 + 65_000 })
    expect(screen.getByRole('timer').textContent).toContain('2:01:05')
  })

  it('asks before leaving while a choice is only on the device', async () => {
    await open()
    const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(leaves()).toBe(true)
    choose('a1')
    expect(leaves()).toBe(false)
    await reply(running())
    expect(leaves()).toBe(true)
  })

  it('submits after the confirmation, and shows only that it arrived', async () => {
    await open()
    press(t.submit)
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: t.submit }))
    expect(last().body.submit).toBe(true)
    await wait(20_000)
    expect(dialog.getByRole('alert').textContent).toBe(t.submitFailed)
    expect(screen.queryByText(t.submitted)).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: t.submit }))
    await reply(ended('SUBMITTED'))
    expect(screen.getByRole('alert').textContent).toBe(
      t.submitted + fillText(n.submittedAt, { time: formatTime(new Date(END)) }) + resultText + n.toExam
    )
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('shows the end of the time, then what did not arrive, without moving the focus twice', async () => {
    await open({ left: 5_000 })
    choose('a1')
    await act(() => last().fail())
    await wait(5_000)
    const message = screen.getByRole('alert')
    expect(message.textContent).toBe(t.timeOver + fillText(n.unknownAtEnd, { count: 1 }))
    await act(() => last().fail())
    await wait(5_000)
    await reply(ended('TIME', 1))
    expect(screen.getByRole('alert')).toBe(message)
    expect(message.textContent).toBe(t.timeOver + resultText + fillText(t.lost, { count: 1 }) + n.toExam)
  })

  it('says that a choice after a submission does not count', async () => {
    await open()
    choose('a1')
    await reply(ended('SUBMITTED', 1))
    expect(screen.getByRole('alert').textContent).toContain(fillText(n.lostAfterSubmit, { count: 1 }))
  })

  it('stays at the end of the session, with the login that returns to this exam', async () => {
    await open()
    choose('a1')
    await act(() => last().respond({ type: 'opaqueredirect', ok: false, status: 0 }))
    const message = screen.getByRole('alert')
    expect(message.textContent).toContain(messages.auth.sessionExpired)
    expect(message.textContent).toContain(fillText(n.waitingForLogin, { count: 1 }))
    expect(screen.getByRole('link', { name: messages.login.submit }).getAttribute('href')).toBe('/login?expired=1&exam=exam')
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('stops for another page, and goes on here at the same question', async () => {
    await open()
    press(t.next)
    choose('b1')
    await reply({ state: 'OTHER_PAGE' })
    expect(screen.getByRole('alert').textContent).toContain(t.otherPage)
    press(t.continueHere)
    await act(() => last().fail())
    expect(screen.getByText(n.openFailed)).toBeDefined()
    press(t.continueHere)
    await reply(running({ questions: three, page: 3, answers: [] }))
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain(fillText(t.question, { number: 2, count: 3 }))
    expect((screen.getByLabelText(/b1/) as HTMLInputElement).checked).toBe(true)
  })

  it.each([
    ['a cancelled exam', { state: 'CANCELLED' } as const, t.cancelled],
    ['a withdrawn makeup exam', ended('WITHDRAWN', 1), t.withdrawn],
  ])('shows %s', async (_, answer, text) => {
    await open()
    choose('a1')
    await reply(answer)
    expect(screen.getByRole('alert').textContent).toContain(text)
    expect(screen.getByRole('alert').textContent).not.toContain(fillText(t.lost, { count: 1 }))
    expect(screen.getByRole('alert').textContent).not.toContain(resultText)
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('leads to the exam page when a makeup exam was started', async () => {
    await open()
    choose('a1')
    await reply(ended('REPLACED'))
    expect(replace).toHaveBeenCalledWith('/exams/exam')
  })

  it('shows a correction at its question, and other changes above it, without moving the focus', async () => {
    await open()
    const radio = screen.getByLabelText(/a1/)
    radio.focus()
    await wait(45_000)
    const endsAt = '2026-12-27T11:00:00.000Z'
    const questions = [question('a', { corrected: true, text: 'new text' }), three[1], question('d', { added: true })]
    await reply(running({ tag: 'T2', questions, endsAt }))
    expect(spoken()).toEqual([
      t.removed + t.added + fillText(t.timeChanged, { time: formatTime(new Date(endsAt)) }), t.corrected,
    ])
    expect(screen.getByRole('group', { name: 'new text' })).toBeDefined()
    expect(document.activeElement).toBe(radio)
    press(n.understood)
    expect(spoken()).toEqual([t.corrected])
    press(t.next)
    expect(spoken()).toEqual([])
  })

  it('empties the page before the browser can keep it', async () => {
    await open()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(document.body.textContent).toBe('')
  })

  it('loads the second font before the connection can be lost', async () => {
    const load = vi.fn(async () => [])
    Object.defineProperty(document, 'fonts', { value: { load }, configurable: true })
    await open()
    expect(load).not.toHaveBeenCalled()
    cleanup()
    await open({ questions: [three[0], question('q', { text: '\uFDFB' })] })
    expect(load).toHaveBeenCalledOnce()
    Reflect.deleteProperty(document, 'fonts')
  })
})

describe('EndedHere', () => {
  const KEY = 'exam-choices:attempt'
  it('shows the end, and what this device could not send', async () => {
    localStorage.setItem(KEY, '[["a",1,1,1]]')
    render(<EndedHere attemptId="attempt" by="TIME" at={END} resultFrom={null} />)
    expect(screen.getByRole('status').textContent).toBe(t.timeOver + t.resultLater)
    await reply(ended('TIME', 1))
    expect(screen.getByRole('status').textContent).toBe(t.timeOver + t.resultLater + fillText(t.lost, { count: 1 }))
    expect(localStorage).toHaveLength(0)
  })

  it('beside visible results: shows only the number, and nothing without one', async () => {
    const { container, rerender } = render(<EndedHere key={1} attemptId="attempt" by="TIME" at={END} resultFrom={FROM} onlyLost />)
    expect(container.textContent).toBe('')
    expect(requests).toHaveLength(0)
    localStorage.setItem(KEY, '[["a",1,1,1]]')
    rerender(<EndedHere key={2} attemptId="attempt" by="TIME" at={END} resultFrom={FROM} onlyLost />)
    await reply(ended('TIME', 1))
    expect(container.textContent).toBe(fillText(t.lost, { count: 1 }))
  })
})
