import type { AttemptState, Choice } from '@/lib/exams/attempts'
import type { Outcome } from '@/lib/academics/change'

// Everything of an open attempt that is not drawing: what is saved, what is only on the device, the time and the connection.
// Without React, so a slow drawing never delays a save.

type Running = Extract<AttemptState, { state: 'RUNNING' }>
export type Question = NonNullable<Running['questions']>[number]
export type Notice = { kind: 'REMOVED' | 'ADDED' } | { kind: 'TIME'; endsAt: string }
export type View = {
  phase: 'LOADING' | 'FAILED' | 'RUNNING' | 'TIME_UP' | 'OTHER_PAGE' | 'LOGIN' | 'CANCELLED' | 'FORBIDDEN' | 'ENDED'
  questions: Question[]; answers: ReadonlyMap<string, number>
  /** Choices that the server has not confirmed */
  waiting: number; offline: boolean; busy: boolean
  submit: 'NO' | 'SENDING' | 'FAILED'
  /** On the clock of performance.now(), which nobody can change (3.3) */
  deadline: number; endsAt: string; notices: Notice[]
  ended: Extract<AttemptState, { state: 'ENDED' }> | null
}
type Reply = Outcome<AttemptState> | 'LOST' | 'LOGIN'

const RETRY = 5_000, QUIET = 45_000, SAVE_LIMIT = 10_000, SUBMIT_LIMIT = 20_000, OPEN_LIMIT = 30_000
const newer = (a: Choice, b: Choice) => a[2] > b[2] || (a[2] === b[2] && a[3] > b[3])

/** 6.3, 6.4: only IDs and numbers. Every use can fail, for example in a private window (6.10) */
const store = {
  key: (attemptId: string) => `exam-choices:${attemptId}`,
  read(attemptId: string): Choice[] {
    try {
      const list: unknown = JSON.parse(localStorage.getItem(store.key(attemptId)) ?? '[]')
      return Array.isArray(list) ? list.filter((c): c is Choice => Array.isArray(c) && c.length === 4 && typeof c[0] === 'string' && c.slice(1).every(Number.isInteger)) : []
    } catch { return [] }
  },
  write(attemptId: string, choices: Choice[]) {
    try { choices.length > 0 ? localStorage.setItem(store.key(attemptId), JSON.stringify(choices)) : localStorage.removeItem(store.key(attemptId)) } catch { /* The open page still has them */ }
  },
}

async function send(method: 'POST' | 'PUT', path: string, body: object, limit: number): Promise<Reply> {
  try {
    const response = await fetch(path, {
      method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(limit),
    })
    if (response.type === 'opaqueredirect') return 'LOGIN'
    return response.ok || response.status === 403 ? await response.json() : 'LOST'
  } catch { return 'LOST' }
}

/** 7.7: what a device still has when the student comes back after the end. The server says how many of them did not arrive */
export async function lostChoices(attemptId: string): Promise<number> {
  const choices = store.read(attemptId)
  if (choices.length === 0) return 0
  const reply = await send('PUT', `/api/attempts/${attemptId}/answers`, { page: 1, tag: '', submit: false, choices }, SAVE_LIMIT)
  if (typeof reply === 'string' || !reply.success || reply.data.state !== 'ENDED') return 0
  store.write(attemptId, [])
  return reply.data.lost
}

export class AttemptClient {
  view: View = {
    phase: 'LOADING', questions: [], answers: new Map(), waiting: 0, offline: false, busy: false, submit: 'NO', deadline: 0, endsAt: '', notices: [], ended: null,
  }
  private listeners = new Set<() => void>()
  private saved = new Map<string, Choice>()
  private waiting = new Map<string, Choice>()
  private page = 0
  private place = 0
  private tag = ''
  private sending = false
  private closed = true
  private timer: ReturnType<typeof setTimeout> | undefined
  private end: ReturnType<typeof setTimeout> | undefined

  constructor(private attemptId: string) {}

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getView = () => this.view
  private show(change: Partial<View>) {
    this.view = { ...this.view, ...change, waiting: this.waiting.size, answers: new Map([...this.saved, ...this.waiting].map(([q, c]) => [q, c[1]])) }
    for (const listener of this.listeners) listener()
  }

  connect = () => {
    this.closed = false
    const now = () => { if (document.visibilityState === 'visible') void this.save() }
    window.addEventListener('online', now)
    document.addEventListener('visibilitychange', now)
    void this.open()
    return () => {
      this.closed = true
      window.removeEventListener('online', now)
      document.removeEventListener('visibilitychange', now)
      clearTimeout(this.timer); clearTimeout(this.end)
    }
  }

  /** Makes this page the one in use, also for "المتابعة هنا" */
  open = async () => {
    if (this.sending) return
    this.sending = true
    this.show({ phase: this.page === 0 ? 'LOADING' : this.view.phase, busy: true })
    const reply = await send('POST', `/api/attempts/${this.attemptId}/page`, {}, OPEN_LIMIT)
    this.sending = false
    if (this.closed) return
    if (typeof reply !== 'string' && reply.success && reply.data.state === 'RUNNING') {
      const { page, answers } = reply.data
      this.page = page!; this.place = 0
      this.saved = new Map(answers!.map((c) => [c[0], c]))
      const kept = this.waiting.size > 0 ? [...this.waiting.values()] : store.read(this.attemptId)
      this.waiting = new Map(kept.filter((c) => { const s = this.saved.get(c[0]); return !s || newer(c, s) }).map((c) => [c[0], c]))
    }
    this.show({ busy: false })
    if (reply === 'LOST' && this.page === 0) { this.show({ phase: 'FAILED' }); return }
    this.receive(reply, performance.now(), performance.now())
    if (this.waiting.size > 0) void this.save()
  }

  choose = (questionId: string, option: number) => {
    if (this.view.phase !== 'RUNNING' || this.view.answers.get(questionId) === option) return
    this.waiting.set(questionId, [questionId, option, this.page, ++this.place])
    store.write(this.attemptId, [...this.waiting.values()])
    this.show({})
    void this.save()
  }

  /** Sends everything that waits. With nothing it only asks for changes (8.1) */
  save = async (submit = false) => {
    if (this.closed || this.page === 0 || (this.sending && !submit) || ['OTHER_PAGE', 'ENDED', 'FORBIDDEN'].includes(this.view.phase)) return
    clearTimeout(this.timer)
    this.sending = true
    const choices = [...this.waiting.values()], sentAt = performance.now()
    const reply = await send('PUT', `/api/attempts/${this.attemptId}/answers`, { page: this.page, tag: this.tag, submit, choices }, submit ? SUBMIT_LIMIT : SAVE_LIMIT)
    this.sending = false
    if (this.closed) return
    if (typeof reply !== 'string' && reply.success && reply.data.state === 'RUNNING') {
      for (const c of choices) {
        this.saved.set(c[0], c)
        if (this.waiting.get(c[0]) === c) this.waiting.delete(c[0]) // Not when the student has chosen again since then
      }
      for (const c of reply.data.newer ?? []) this.saved.set(c[0], c)
      store.write(this.attemptId, [...this.waiting.values()])
    }
    this.receive(reply, sentAt, performance.now())
  }

  submit = async () => {
    this.show({ submit: 'SENDING' })
    await this.save(true)
    if (this.view.phase === 'RUNNING') this.show({ submit: 'FAILED' })
  }
  dismiss = () => this.show({ notices: [], submit: this.view.submit === 'FAILED' ? 'NO' : this.view.submit })

  private receive(reply: Reply, sentAt: number, gotAt: number) {
    if (reply === 'LOGIN') return this.show({ phase: 'LOGIN' })
    if (reply === 'LOST' || (!reply.success && 'error' in reply && reply.error === 'auth.busy')) { this.show({ offline: true }); return this.again(RETRY) }
    if (!reply.success) return this.show({ phase: 'FORBIDDEN' })
    const s = reply.data
    if (s.state === 'ENDED') { this.waiting.clear(); store.write(this.attemptId, []); return this.show({ phase: 'ENDED', ended: s, questions: [], offline: false }) }
    if (s.state !== 'RUNNING') { this.show({ phase: s.state, offline: false }); return s.state === 'CANCELLED' ? this.again(QUIET) : undefined }

    const notices = [...this.view.notices], before = this.view.questions
    if (s.questions && before.length > 0) {
      const ids = new Set(s.questions.map((q) => q.id)), old = new Set(before.map((q) => q.id))
      if (before.some((q) => !ids.has(q.id))) notices.push({ kind: 'REMOVED' })
      if (s.questions.some((q) => q.added && !old.has(q.id))) notices.push({ kind: 'ADDED' })
      for (const id of [...this.waiting.keys()]) if (!ids.has(id)) this.waiting.delete(id)
    }
    if (this.view.endsAt && this.view.endsAt !== s.endsAt) notices.push({ kind: 'TIME', endsAt: s.endsAt })
    this.tag = s.tag
    // The server measured `left` somewhere between sending and receiving. A slow answer says less than the one before
    const deadline = this.view.endsAt === s.endsAt && gotAt - sentAt > 3_000 ? this.view.deadline : (sentAt + gotAt) / 2 + s.left
    this.show({ phase: 'RUNNING', questions: s.questions ?? before, notices, endsAt: s.endsAt, deadline, offline: false })
    clearTimeout(this.end)
    this.end = setTimeout(this.timeUp, Math.min(Math.max(0, deadline - performance.now()), 2 ** 31 - 1))
    this.again(this.waiting.size > 0 ? 0 : QUIET)
  }

  /** 7.6: no more choices, and the rest goes out at once. The server decides whether it was in time */
  timeUp = () => { if (this.view.phase === 'RUNNING') { this.show({ phase: 'TIME_UP' }); void this.save(); if (this.sending) this.again(1_000) } }

  private again(delay: number) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.save(), delay) }
}
