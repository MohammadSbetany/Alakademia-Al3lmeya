import type { Outcome } from '@/lib/academics/change'
import type { AttemptState, Choice } from '@/lib/exams/attempts'
import { forget, forgetAll, isNewer, keep, readKept } from './kept-choices'

// Everything of an open attempt that is not drawing: what is saved, what is only on the device, the time and the connection.
// Without React, so a slow drawing never delays a save. A choice counts as saved only when an answer of the server says so.

type Running = Extract<AttemptState, { state: 'RUNNING' }>
export type Ended = Extract<AttemptState, { state: 'ENDED' }>
export type Question = NonNullable<Running['questions']>[number]
export type Notice = { kind: 'REMOVED' | 'ADDED' } | { kind: 'TIME'; endsAt: string }
export type View = {
  phase: 'LOADING' | 'FAILED' | 'RUNNING' | 'TIME_UP' | 'OTHER_PAGE' | 'LOGIN' | 'CANCELLED' | 'FORBIDDEN' | 'ENDED'
  questions: Question[]
  /** The option of each question, saved or not */
  answers: ReadonlyMap<string, number>
  /** Choices that the server has not confirmed */
  waiting: number
  /** False when the device could not keep a choice, so only the open page has it (6.10) */
  kept: boolean
  offline: boolean
  /** This page is being opened, and the last try to open it got no answer */
  opening: boolean
  openFailed: boolean
  submit: 'NO' | 'SENDING' | 'FAILED'
  /** On the clock of performance.now(), which nobody can change (3.3) */
  deadline: number
  endsAt: string
  notices: Notice[]
  ended: Ended | null
}
/** LOST: nobody knows whether the server did it. BUSY: it did not */
type Reply = { success: true; data: AttemptState } | 'REFUSED' | 'BUSY' | 'LOST' | 'LOGIN'

const SECOND = 1_000
const RETRY = 5 * SECOND
const ASK_FOR_CHANGES = 45 * SECOND
const SLOW = 10 * SECOND
const LIMIT = { open: 30 * SECOND, save: SLOW, submit: 20 * SECOND }
/** An answer that took longer says too little about the time */
const EXACT = 3 * SECOND

const STOPPED: View['phase'][] = ['OTHER_PAGE', 'FORBIDDEN', 'ENDED']

async function send(method: 'POST' | 'PUT', path: string, body: object, limit: number): Promise<Reply> {
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // Only requireAuth() redirects here, and the page must stay (6.8)
      redirect: 'manual',
      cache: 'no-store',
      keepalive: true, // Goes on when the page is closed right after a choice
      signal: AbortSignal.timeout(limit),
    })
    if (response.type === 'opaqueredirect') return 'LOGIN'
    if (!response.ok && response.status !== 403) return 'LOST'
    const answer: Outcome<AttemptState> = await response.json()
    if (answer.success === true) return typeof answer.data?.state === 'string' ? answer : 'LOST'
    if (answer.success !== false) return 'LOST'
    const error = 'error' in answer ? answer.error : null
    if (error === 'auth.sessionExpired') return 'LOGIN' // It ended while the request ran
    return error === 'auth.busy' ? 'BUSY' : 'REFUSED'
  } catch {
    return 'LOST' // Offline, time over, no JSON, or the answer broke off
  }
}

const answersPath = (attemptId: string) => `/api/attempts/${attemptId}/answers`

/**
 * 7.7: after the end, how many of the choices on this device did not arrive. Null: not known now, so the device keeps them.
 * Also when the student opens the exam only later.
 */
export async function lostChoices(attemptId: string, choices = readKept(attemptId)): Promise<number | null> {
  if (choices.length === 0) return 0
  const reply = await send('PUT', answersPath(attemptId), { page: 1, tag: '', submit: false, choices }, LIMIT.save)
  if (typeof reply === 'string' || reply.data.state !== 'ENDED') return null
  forgetAll(attemptId)
  return reply.data.lost
}

export class AttemptClient {
  view: View = {
    phase: 'LOADING', questions: [], answers: new Map(), waiting: 0, kept: true, offline: false, opening: false, openFailed: false,
    submit: 'NO', deadline: 0, endsAt: '', notices: [], ended: null,
  }
  private listeners = new Set<() => void>()
  private saved = new Map<string, Choice>()
  private waiting = new Map<string, Choice>()
  /** The number that the server gave to this page, and the number of the last choice in it */
  private page = 0
  private place = 0
  private tag = ''
  private closed = true
  /** The newest request that has no answer yet */
  private sending: { choices: Choice[]; sentAt: number } | null = null
  private unanswered = 0
  /** Something happened during a request, so its answer may be old already */
  private askAgain = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private slow: ReturnType<typeof setTimeout> | undefined
  private end: ReturnType<typeof setTimeout> | undefined

  constructor(private attemptId: string) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getView = (): View => this.view

  private show(change: Partial<View>) {
    this.view = { ...this.view, ...change }
    this.view.waiting = this.unsaved().length
    this.view.answers = new Map([...this.saved, ...this.waiting].map(([question, choice]) => [question, choice[1]]))
    for (const listener of this.listeners) listener()
  }

  /** A choice for a removed question waits on the device, and is sent if the question returns (8.3) */
  private unsaved(): Choice[] {
    const shown = new Set(this.view.questions.map((q) => q.id))
    return [...this.waiting.values()].filter((choice) => shown.has(choice[0]))
  }

  connect = () => {
    this.closed = false
    const visible = () => { if (document.visibilityState === 'visible') this.retry() }
    const offline = () => { if (this.page > 0 && !STOPPED.includes(this.view.phase)) this.show({ offline: true }) }
    window.addEventListener('online', this.retry)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', visible)
    void this.open()
    return () => {
      this.closed = true
      window.removeEventListener('online', this.retry)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', visible)
      for (const timer of [this.timer, this.slow, this.end]) clearTimeout(timer)
    }
  }

  private retry = () => void (this.page === 0 ? this.open() : this.save())

  /** Makes this page the one in use, also for "continue here" (6.5, 6.7) */
  open = async () => {
    if (this.closed || this.sending || this.view.phase === 'ENDED' || (this.page === 0 && this.view.phase === 'FORBIDDEN')) return
    const request = { choices: [], sentAt: performance.now() }
    this.sending = request
    this.show({ opening: true, openFailed: false, ...(this.view.phase === 'FAILED' && { phase: 'LOADING' }) })
    const reply = await send('POST', `/api/attempts/${this.attemptId}/page`, {}, LIMIT.open)
    this.sending = null
    if (this.closed) return
    this.show({ opening: false })
    if (reply === 'LOST' || reply === 'BUSY') return this.show({ openFailed: true, ...(this.page === 0 && { phase: 'FAILED' }) })
    if (typeof reply !== 'string' && reply.data.state === 'RUNNING') {
      this.page = reply.data.page!
      this.place = 0
      this.saved = new Map(reply.data.answers!.map((choice) => [choice[0], choice]))
      // 6.6: older ones than the saved answer are dropped, also those of another tab
      for (const choice of readKept(this.attemptId)) {
        if (choice[2] >= this.page) continue // Damaged: the server would refuse everything that is sent with it
        const own = this.waiting.get(choice[0])
        if (!own || isNewer(choice, own)) this.waiting.set(choice[0], choice)
      }
      for (const choice of this.saved.values()) this.settle(choice)
      forget(this.attemptId, this.saved)
    }
    this.receive(reply, request)
    // All questions together took too long to know the time exactly (3.3)
    if (performance.now() - request.sentAt > EXACT && this.view.phase === 'RUNNING') void this.save()
  }

  choose = (questionId: string, option: number) => {
    const { phase, submit, answers, deadline } = this.view
    if (phase !== 'RUNNING' || submit === 'SENDING' || answers.get(questionId) === option) return
    if (performance.now() >= deadline) return this.timeUp() // The timer of a busy phone can be late
    const choice: Choice = [questionId, option, this.page, ++this.place]
    if (this.unsaved().length === 0) this.watch(performance.now())
    this.waiting.set(questionId, choice)
    this.show({ kept: keep(this.attemptId, choice) })
    // One request at a time, but a slow one does not hold back a choice for more than a second (5.1)
    const wait = this.sending && this.sending.choices.length > 0 ? this.sending.sentAt + SECOND - performance.now() : 0
    if (wait > 0) this.later(wait)
    else void this.save()
  }

  /** Sends everything that is not saved. With nothing it only asks for changes (8.1) */
  save = async () => {
    if (this.closed || this.page === 0 || STOPPED.includes(this.view.phase)) return
    if (this.sending) {
      const hasNew = this.unsaved().some((choice) => !this.sending!.choices.includes(choice))
      if (!hasNew || (this.unanswered > 1 && this.view.phase === 'RUNNING')) {
        this.askAgain = true
        return
      }
    }
    await this.request(false)
  }

  /** 7.3: with everything that is not saved, in one request */
  submit = async () => {
    if (this.view.phase !== 'RUNNING' || this.view.submit === 'SENDING') return
    this.show({ submit: 'SENDING' })
    await this.request(true)
    const { phase, submit } = this.getView()
    if (submit === 'SENDING') this.show({ submit: phase === 'RUNNING' ? 'FAILED' : 'NO' })
  }

  closeSubmit = () => this.show({ submit: 'NO' })
  hideNotices = () => this.show({ notices: [] })

  private async request(submit: boolean) {
    clearTimeout(this.timer)
    const request = { choices: this.unsaved(), sentAt: performance.now() }
    this.sending = request
    this.askAgain = false
    this.unanswered++
    const body = { page: this.page, tag: this.tag, submit, choices: request.choices }
    const reply = await send('PUT', answersPath(this.attemptId), body, submit ? LIMIT.submit : LIMIT.save)
    this.unanswered--
    const newest = this.sending === request
    if (newest) this.sending = null
    if (this.closed) return
    if (newest) this.receive(reply, request)
    // A newer request is under way. This answer still tells what is saved, but not how things are now
    else if (typeof reply !== 'string' && reply.data.state === 'RUNNING' && this.confirm(reply.data, request.choices)) this.show({})
  }

  /** The server has this answer: the device needs no older one */
  private settle(choice: Choice) {
    const saved = this.saved.get(choice[0])
    if (!saved || isNewer(choice, saved)) this.saved.set(choice[0], choice)
    const waiting = this.waiting.get(choice[0])
    if (waiting && !isNewer(waiting, choice)) this.waiting.delete(choice[0])
  }

  /** The server skips a question that admin has just removed (5.6), so its choice is not saved. False: nothing is known */
  private confirm(answer: Running, sent: Choice[]): boolean {
    const questions = answer.questions ?? (answer.tag === this.tag ? this.view.questions : null)
    if (!questions) return false
    const shown = new Set(questions.map((q) => q.id))
    for (const choice of sent) if (shown.has(choice[0])) this.settle(choice)
    for (const choice of answer.newer ?? []) this.settle(choice)
    if (sent.length > 0) forget(this.attemptId, this.saved)
    return true
  }

  private receive(reply: Reply, { choices, sentAt }: { choices: Choice[]; sentAt: number }) {
    const now = performance.now()
    if (this.view.phase === 'ENDED') return
    if (reply === 'LOGIN') return this.show({ phase: 'LOGIN' })
    if (reply === 'REFUSED') return this.show({ phase: 'FORBIDDEN' })
    if (reply === 'LOST' || reply === 'BUSY') {
      if (reply === 'LOST') this.show({ offline: true })
      // From one try to the next at most 10 seconds (6.2)
      return this.later(Math.max(0, Math.min(RETRY, sentAt + SLOW - now)))
    }
    const answer = reply.data
    if (answer.state === 'ENDED') return this.finish(answer, choices)
    if (answer.state !== 'RUNNING') {
      this.show({ phase: answer.state, offline: false })
      if (answer.state === 'CANCELLED') this.later(ASK_FOR_CHANGES) // It can be restored (8.7)
      return
    }

    this.confirm(answer, choices)
    this.tag = answer.tag
    const deadline = this.deadlineOf(answer, sentAt, now)
    // At 0 this page can be a moment too early. More than that is a longer time from admin
    const over = this.view.phase === 'TIME_UP' && deadline - now < EXACT
    const notices = this.noticesOf(answer)
    this.show({
      phase: over ? 'TIME_UP' : 'RUNNING', questions: answer.questions ?? this.view.questions,
      notices, endsAt: answer.endsAt, deadline, offline: false,
    })
    clearTimeout(this.end)
    if (over) return this.later(Math.max(0, deadline - now) + SECOND / 2)
    this.end = setTimeout(this.timeUp, Math.max(0, deadline - now))
    const more = this.unsaved().length > 0
    // What still waits was chosen after this request, so its 10 seconds began then at the earliest
    if (more) this.watch(choices.length > 0 ? sentAt : now)
    else clearTimeout(this.slow)
    this.later(more || this.askAgain ? 0 : ASK_FOR_CHANGES)
  }

  /** The server measured `left` at some moment between the sending and the receiving */
  private deadlineOf({ endsAt, left }: Running, sentAt: number, gotAt: number): number {
    const exact = gotAt - sentAt <= EXACT || this.view.endsAt !== endsAt
    if (exact) return (sentAt + gotAt) / 2 + left
    // A slow answer only corrects what cannot be true, for example after the phone slept
    return Math.min(Math.max(this.view.deadline, sentAt + left), gotAt + left)
  }

  private noticesOf(answer: Running): Notice[] {
    const { questions: before, endsAt } = this.view
    const found: Notice[] = []
    if (answer.questions && before.length > 0) {
      const now = new Set(answer.questions.map((q) => q.id))
      const old = new Set(before.map((q) => q.id))
      if (before.some((q) => !now.has(q.id))) found.push({ kind: 'REMOVED' })
      if (answer.questions.some((q) => q.added && !old.has(q.id))) found.push({ kind: 'ADDED' })
    }
    if (endsAt !== '' && endsAt !== answer.endsAt) found.push({ kind: 'TIME', endsAt: answer.endsAt })
    if (found.length === 0) return this.view.notices // The same list, so nothing is read out again
    return [...this.view.notices.filter((notice) => !found.some((other) => other.kind === notice.kind)), ...found]
  }

  /** The device forgets its choices only when the server has said how many of them did not arrive (7.7) */
  private finish(ended: Ended, asked: Choice[]) {
    const left = new Map(readKept(this.attemptId).map((choice) => [choice[0], choice]))
    for (const choice of this.waiting.values()) {
      const other = left.get(choice[0])
      if (!other || isNewer(choice, other)) left.set(choice[0], choice)
    }
    const all = [...left.values()].every((choice) => asked.some((other) => other[0] === choice[0] && !isNewer(choice, other)))
    this.saved.clear()
    this.waiting.clear()
    for (const timer of [this.timer, this.slow, this.end]) clearTimeout(timer)
    this.show({ phase: 'ENDED', ended, questions: [], notices: [], offline: false, submit: 'NO' })
    if (all) return forgetAll(this.attemptId)
    void lostChoices(this.attemptId, [...left.values()]).then((lost) => {
      if (lost !== null && !this.closed) this.show({ ended: { ...ended, lost } })
    })
  }

  /** 7.6: no more choices, and the rest goes out at once. The server decides whether it was in time */
  private timeUp = () => {
    if (this.view.phase !== 'RUNNING') return
    this.show({ phase: 'TIME_UP' })
    void this.save()
  }

  /** 6.1: not confirmed for 10 seconds */
  private watch(since: number) {
    clearTimeout(this.slow)
    this.slow = setTimeout(() => {
      if (this.unsaved().length > 0) this.show({ offline: true })
    }, Math.max(0, since + SLOW - performance.now()))
  }

  private later(delay: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(this.retry, delay)
  }
}
