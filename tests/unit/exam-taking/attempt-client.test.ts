// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AttemptClient, lostChoices } from '@/components/exam-taking/attempt-client'
import type { AttemptState } from '@/lib/exams/attempts'
import { fakeServer, question, running, type Request } from './fake-server'

const KEY = 'exam-choices:attempt'
const three = ['a', 'b', 'c'].map((id) => question(id))
const opened = (more: object = {}) => running({ questions: three, page: 1, answers: [], ...more })
const ended = (by: 'SUBMITTED' | 'TIME' | 'REPLACED' | 'WITHDRAWN', lost = 0): AttemptState =>
  ({ state: 'ENDED', by, at: '2026-12-27T09:00:00.000Z', lost, resultFrom: null })

let requests: Request[]
let client: AttemptClient
let close: () => void
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  requests = fakeServer()
  client = new AttemptClient('attempt')
  close = () => {}
})
afterEach(() => {
  close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const last = () => requests.at(-1)!
const device = () => JSON.parse(localStorage.getItem(KEY) ?? '[]')
const view = () => client.view
async function open(data: AttemptState = opened()) {
  close = client.connect()
  await last().answer(data)
}

describe('opening', () => {
  it('shows the questions, the saved answers and the time of the server', async () => {
    await open(opened({ answers: [['b', 2, 1, 1]], page: 4 }))
    expect(requests.map(({ path }) => path)).toEqual(['/api/attempts/attempt/page'])
    expect(view()).toMatchObject({ phase: 'RUNNING', questions: three, waiting: 0, offline: false })
    expect([...view().answers]).toEqual([['b', 2]])
    expect(view().deadline - performance.now()).toBeCloseTo(60 * 60_000, -1)
  })

  it.each([
    ['no connection', () => last().fail()],
    ['a busy site', () => last().refuse('auth.busy')],
    ['an error of the server', () => last().respond({ ok: false, status: 502, type: 'basic' })],
    ['no answer', () => wait(30_000)],
  ])('offers to try again after %s', async (_, happens) => {
    close = client.connect()
    await happens()
    expect(view()).toMatchObject({ phase: 'FAILED', opening: false })
    void client.open()
    expect(view().phase).toBe('LOADING')
    await last().answer(opened())
    expect(view().phase).toBe('RUNNING')
  })

  it('tries again by itself when the connection returns', async () => {
    close = client.connect()
    await last().fail()
    window.dispatchEvent(new Event('online'))
    await last().answer(opened())
    expect(view().phase).toBe('RUNNING')
  })

  it('sends the choices of a closed page, but none that is older than a saved answer', async () => {
    localStorage.setItem(KEY, JSON.stringify([['a', 1, 1, 5], ['b', 1, 1, 6], ['c', 1, 3, 1], ['gone', 1, 1, 1], ['a', 9, 1, 1], 'x']))
    await open(opened({ page: 4, answers: [['b', 3, 2, 1], ['c', 1, 3, 1]] }))
    expect(view().answers.get('b')).toBe(3)
    expect(view().waiting).toBe(1)
    await wait(0)
    expect(last().body).toEqual({ page: 4, tag: 'T1', submit: false, choices: [['a', 1, 1, 5]] })
    await last().answer(running())
    expect(view().waiting).toBe(0)
    // Not lost: its question can come back
    expect(device()).toEqual([['gone', 1, 1, 1]])
  })

  it('ignores a damaged choice that would block every other one', async () => {
    localStorage.setItem(KEY, JSON.stringify([['a', 1, 9, 5]]))
    await open()
    client.choose('b', 1)
    expect(last().body.choices).toEqual([['b', 1, 1, 1]])
  })
})

describe('saving', () => {
  it('sends a choice at once, and says "saved" only after the answer', async () => {
    await open()
    client.choose('a', 3)
    expect(last().body).toEqual({ page: 1, tag: 'T1', submit: false, choices: [['a', 3, 1, 1]] })
    expect(view()).toMatchObject({ waiting: 1, offline: false })
    expect(device()).toEqual([['a', 3, 1, 1]])
    await last().answer(running())
    expect(view().waiting).toBe(0)
    expect(localStorage).toHaveLength(0)
    client.choose('a', 3)
    expect(requests).toHaveLength(2)
  })

  it('sends one request at a time, and never confirms a choice that was made meanwhile', async () => {
    await open()
    client.choose('a', 1)
    client.choose('a', 2)
    client.choose('b', 4)
    expect(requests).toHaveLength(2)
    await last().answer(running())
    expect(view().waiting).toBe(2)
    expect(view().answers.get('a')).toBe(2)
    await wait(0)
    expect(last().body.choices).toEqual([['a', 2, 1, 2], ['b', 4, 1, 3]])
    await last().answer(running())
    expect(view().waiting).toBe(0)
  })

  it('does not let a slow request hold back a choice for more than a second', async () => {
    await open()
    client.choose('a', 1)
    await wait(300)
    client.choose('b', 2)
    await wait(690)
    expect(requests).toHaveLength(2)
    await wait(20)
    expect(last().body.choices).toEqual([['a', 1, 1, 1], ['b', 2, 1, 2]])
    client.choose('c', 3)
    await wait(2_000)
    expect(requests).toHaveLength(3) // Never three at once
    // The older answer comes last, and still counts for its own choice only
    await requests[1].answer(running())
    expect(view().waiting).toBe(2)
    await requests[2].answer(running())
    expect(view().waiting).toBe(1)
    await wait(0)
    expect(last().body.choices).toEqual([['c', 3, 1, 3]])
  })

  it('does not wait for a request that only asks for changes', async () => {
    await open()
    await wait(45_000)
    expect(last().body.choices).toEqual([])
    client.choose('a', 1)
    expect(last().body.choices).toEqual([['a', 1, 1, 1]])
  })

  it('shows a newer answer of another page', async () => {
    await open()
    client.choose('a', 1)
    await last().answer(running({ newer: [['a', 4, 2, 1]] }))
    expect([...view().answers]).toEqual([['a', 4]])
    expect(view().waiting).toBe(0)
  })

  it('asks for changes every 45 seconds, and only sends the mark that it has', async () => {
    await open()
    await wait(44_000)
    expect(requests).toHaveLength(1)
    await wait(1_000)
    expect(last().body).toEqual({ page: 1, tag: 'T1', submit: false, choices: [] })
    await last().answer(running({ tag: 'T2', questions: three }))
    await wait(45_000)
    expect(last().body.tag).toBe('T2')
  })
})

describe('a lost connection', () => {
  it('says so after 10 seconds without an answer, and tries again at least every 10 seconds', async () => {
    await open()
    client.choose('a', 1)
    await wait(9_900)
    expect(view().offline).toBe(false)
    await wait(100)
    expect(view()).toMatchObject({ offline: true, waiting: 1, phase: 'RUNNING' })
    client.choose('b', 2)
    await wait(35_000)
    const times = requests.slice(1).map(({ at }) => at)
    expect(Math.max(...times.slice(1).map((at, i) => at - times[i]))).toBeLessThan(10_010) // A timer of 0 takes 1 ms here
    expect(last().body.choices).toEqual([['a', 1, 1, 1], ['b', 2, 1, 2]])
    await last().answer(running())
    expect(view()).toMatchObject({ offline: false, waiting: 0 })
  })

  it('counts the 10 seconds from the choice, not from its request', async () => {
    await open()
    client.choose('a', 1)
    await wait(500)
    client.choose('b', 1)
    await wait(400)
    await last().answer(running())
    await wait(8_000)
    expect(view().offline).toBe(false)
    await wait(1_600)
    expect(view().offline).toBe(true)
  })

  it('tries again 5 seconds after a failure, and at once when the connection returns', async () => {
    await open()
    client.choose('a', 1)
    await last().fail()
    expect(view().offline).toBe(true)
    await wait(4_900)
    expect(requests).toHaveLength(2)
    await wait(100)
    expect(requests).toHaveLength(3)
    await last().fail()
    window.dispatchEvent(new Event('online'))
    expect(requests).toHaveLength(4)
  })

  it('knows it at once when the phone says so', async () => {
    await open()
    window.dispatchEvent(new Event('offline'))
    expect(view().offline).toBe(true)
  })

  it.each([
    ['an answer without JSON', { ok: true, status: 200, type: 'basic', json: async () => { throw new SyntaxError() } }],
    ['an answer of something else', { ok: true, status: 200, type: 'basic', json: async () => ({ ok: true }) }],
    ['an empty success', { ok: true, status: 200, type: 'basic', json: async () => ({ success: true }) }],
    ['an error of the server', { ok: false, status: 500, type: 'basic' }],
  ])('takes %s for no answer', async (_, response) => {
    await open()
    client.choose('a', 1)
    await last().respond(response as Partial<Response>)
    expect(view()).toMatchObject({ phase: 'RUNNING', waiting: 1, offline: true })
    expect(device()).toHaveLength(1)
  })

  it('keeps the choices of a busy site and sends them later', async () => {
    await open()
    client.choose('a', 1)
    await last().refuse('auth.busy')
    expect(view()).toMatchObject({ phase: 'RUNNING', waiting: 1, offline: false })
    await wait(5_000)
    expect(last().body.choices).toEqual([['a', 1, 1, 1]])
  })

  it('works without storage on the device', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    await open()
    client.choose('a', 1)
    expect(view().kept).toBe(false)
    await last().fail()
    await wait(5_000)
    await last().answer(running())
    expect(view().waiting).toBe(0)
  })
})

describe('the time', () => {
  const left = () => Math.round((view().deadline - performance.now()) / 1000)

  it('does not follow a changed clock of the device', async () => {
    await open()
    vi.setSystemTime(new Date('2030-01-01'))
    await wait(10_000)
    expect(left()).toBe(3590)
  })

  it('is not moved by a slow answer, except when it cannot be true', async () => {
    await open()
    await wait(45_000)
    await wait(8_000)
    await last().answer(running({ left: 3_600_000 - 46_000 })) // Measured one second after the sending
    expect(left()).toBe(3547)
    await wait(45_000)
    await wait(4_000)
    await last().answer(running({ left: 600_000 })) // The phone slept
    expect(left()).toBeLessThanOrEqual(600)
  })

  it('asks again after a slow opening and after an answer from before the phone slept', async () => {
    close = client.connect()
    await wait(8_000)
    await last().answer(opened())
    expect(requests).toHaveLength(2)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(requests).toHaveLength(2)
    await last().answer(running())
    await wait(0)
    expect(requests).toHaveLength(3)
  })

  it('shows a new end', async () => {
    await open()
    client.choose('a', 1)
    await last().answer(running({ left: 600_000, endsAt: '2026-12-27T09:10:00.000Z' }))
    expect(left()).toBe(600)
    expect(view().notices).toEqual([{ kind: 'TIME', endsAt: '2026-12-27T09:10:00.000Z' }])
    client.hideNotices()
    await wait(45_000)
    await last().answer(running({ left: 555_000, endsAt: '2026-12-27T09:10:00.000Z' }))
    expect(view().notices).toEqual([])
  })

  it('at 0: no more choices, and the rest goes out at once, also beside a running request', async () => {
    await open(opened({ left: 5_000 }))
    await wait(4_800)
    client.choose('a', 1)
    client.choose('b', 2)
    await wait(200)
    expect(view().phase).toBe('TIME_UP')
    expect(last().body.choices).toEqual([['a', 1, 1, 1], ['b', 2, 1, 2]])
    client.choose('c', 3)
    expect(view().answers.has('c')).toBe(false)
    await last().answer(ended('TIME', 1))
    expect(view()).toMatchObject({ phase: 'ENDED', ended: { by: 'TIME', lost: 1 }, questions: [] })
    expect(localStorage).toHaveLength(0)
  })

  it('at 0 without a connection: keeps the choices until the server has counted them', async () => {
    await open(opened({ left: 5_000 }))
    client.choose('a', 1)
    await last().fail()
    await wait(5_000)
    await last().fail()
    expect(view()).toMatchObject({ phase: 'TIME_UP', offline: true, waiting: 1 })
    expect(device()).toHaveLength(1)
    await wait(5_000)
    await last().answer(ended('TIME', 1))
    expect(view().ended!.lost).toBe(1)
  })

  it('a moment too early: stays over, and asks again', async () => {
    await open(opened({ left: 5_000 }))
    await wait(5_000)
    await last().answer(running({ left: 800 }))
    expect(view().phase).toBe('TIME_UP')
    await wait(1_300)
    await last().answer(ended('TIME'))
    expect(view().phase).toBe('ENDED')
  })

  it('goes on when admin gave more time', async () => {
    await open(opened({ left: 5_000 }))
    await wait(5_000)
    await last().answer(running({ left: 600_000, endsAt: '2026-12-27T11:00:00.000Z' }))
    expect(view()).toMatchObject({ phase: 'RUNNING', notices: [{ kind: 'TIME' }] })
  })
})

describe('submitting', () => {
  it('sends everything that is not saved in the same request, also beside a running one', async () => {
    await open()
    client.choose('a', 1)
    client.choose('b', 2)
    void client.submit()
    expect(last().body).toMatchObject({ submit: true, choices: [['a', 1, 1, 1], ['b', 2, 1, 2]] })
    expect(view().submit).toBe('SENDING')
    await last().answer(ended('SUBMITTED'))
    expect(view()).toMatchObject({ phase: 'ENDED', submit: 'NO', ended: { by: 'SUBMITTED' } })
    // The answer of the save comes late
    await requests[1].answer(running())
    expect(view().phase).toBe('ENDED')
    expect(localStorage).toHaveLength(0)
    await wait(60_000)
    expect(requests).toHaveLength(3)
  })

  it('without an answer within 20 seconds it failed, and the exam goes on', async () => {
    await open()
    void client.submit()
    void client.submit()
    expect(requests).toHaveLength(2)
    client.choose('a', 1)
    await wait(19_900)
    expect(view().submit).toBe('SENDING')
    await wait(100)
    expect(view()).toMatchObject({ phase: 'RUNNING', submit: 'FAILED' })
    client.closeSubmit()
    client.choose('a', 1)
    // The submission had arrived, only its answer was lost
    await last().answer(ended('SUBMITTED', 1))
    expect(view()).toMatchObject({ phase: 'ENDED', ended: { by: 'SUBMITTED' } })
  })

  it('is not a submission when the site is busy', async () => {
    await open()
    void client.submit()
    await last().refuse('auth.busy')
    expect(view()).toMatchObject({ phase: 'RUNNING', submit: 'FAILED' })
  })
})

describe('the end', () => {
  it('counts also a choice that was made during the last request', async () => {
    await open()
    client.choose('a', 1)
    client.choose('b', 1)
    await last().answer(ended('TIME', 1))
    expect(view()).toMatchObject({ phase: 'ENDED', ended: { lost: 1 } })
    expect(device()).toHaveLength(2)
    expect(last().body.choices).toHaveLength(2)
    await last().answer(ended('TIME', 2))
    expect(view().ended!.lost).toBe(2)
    expect(localStorage).toHaveLength(0)
  })

  it('found while opening: asks first how many kept choices did not arrive', async () => {
    localStorage.setItem(KEY, JSON.stringify([['a', 1, 1, 5]]))
    await open(ended('TIME'))
    expect(last().body.choices).toEqual([['a', 1, 1, 5]])
    await last().answer(ended('TIME', 1))
    expect(view().ended!.lost).toBe(1)
    expect(localStorage).toHaveLength(0)
  })

  it('is asked later on the exam page, and the device forgets only after an answer', async () => {
    expect(await lostChoices('attempt')).toBe(0)
    expect(requests).toHaveLength(0)
    localStorage.setItem(KEY, JSON.stringify([['a', 1, 1, 5]]))
    let lost = lostChoices('attempt')
    await last().fail()
    expect(await lost).toBeNull()
    expect(device()).toHaveLength(1)
    lost = lostChoices('attempt')
    await last().answer(ended('TIME', 1))
    expect(await lost).toBe(1)
    expect(localStorage).toHaveLength(0)
  })
})

describe('what stops the page', () => {
  it('a login on another device: the page stays and keeps the choices, and goes on after a new login', async () => {
    await open()
    client.choose('a', 1)
    await last().respond({ type: 'opaqueredirect', ok: false, status: 0 })
    expect(view()).toMatchObject({ phase: 'LOGIN', waiting: 1 })
    client.choose('b', 1)
    expect(view().waiting).toBe(1)
    expect(device()).toEqual([['a', 1, 1, 1]])
    await wait(60_000)
    expect(requests).toHaveLength(2)
    // The student logged in in another tab and comes back
    document.dispatchEvent(new Event('visibilitychange'))
    await last().answer(running())
    expect(view()).toMatchObject({ phase: 'RUNNING', waiting: 0 })
  })

  it('a session that ends while the request runs', async () => {
    await open()
    client.choose('a', 1)
    await last().refuse('auth.sessionExpired')
    expect(view()).toMatchObject({ phase: 'LOGIN', waiting: 1 })
  })

  it('another page: nothing more is sent until the student goes on here', async () => {
    await open()
    client.choose('a', 1)
    await last().answer({ state: 'OTHER_PAGE' })
    expect(view()).toMatchObject({ phase: 'OTHER_PAGE', waiting: 1 })
    await wait(60_000)
    expect(requests).toHaveLength(2)
    // The other tab chose something too, and it was not saved
    localStorage.setItem(KEY, JSON.stringify([['a', 1, 1, 1], ['b', 2, 2, 1]]))
    void client.open()
    await last().fail()
    expect(view()).toMatchObject({ phase: 'OTHER_PAGE', openFailed: true, opening: false })
    void client.open()
    await last().answer(opened({ page: 3, answers: [['c', 4, 2, 2]] }))
    await wait(0)
    expect(last().body).toMatchObject({ page: 3, choices: [['a', 1, 1, 1], ['b', 2, 2, 1]] })
    expect(view().answers.get('c')).toBe(4)
  })

  it('a tab removes only its own choices from the device', async () => {
    await open()
    client.choose('a', 1)
    localStorage.setItem(KEY, JSON.stringify([...device(), ['b', 2, 2, 1]]))
    await last().answer(running())
    expect(device()).toEqual([['b', 2, 2, 1]])
  })

  it('a cancelled exam, until it is restored', async () => {
    await open()
    client.choose('a', 1)
    await last().answer({ state: 'CANCELLED' })
    expect(view().phase).toBe('CANCELLED')
    await wait(45_000)
    expect(last().body.choices).toHaveLength(1)
    await last().answer(running())
    expect(view()).toMatchObject({ phase: 'RUNNING', waiting: 0 })
  })

  it('a refusal, also with the status 403', async () => {
    await open()
    client.choose('a', 1)
    await last().refuse('auth.actionForbidden', 403)
    expect(view().phase).toBe('FORBIDDEN')
    expect(device()).toHaveLength(1)
  })
})

describe('changes of admin', () => {
  it('a removed question: its choice is not called saved, and is sent when it returns', async () => {
    await open(opened({ answers: [['b', 1, 1, 1]], page: 2 }))
    client.choose('b', 2)
    await last().answer(running({ tag: 'T2', questions: [three[0], three[2]] }))
    expect(view()).toMatchObject({ notices: [{ kind: 'REMOVED' }], waiting: 0 })
    expect(device()).toEqual([['b', 2, 2, 1]])
    await wait(45_000)
    expect(last().body.choices).toEqual([])
    await last().answer(running({ tag: 'T1', questions: three }))
    expect(view().waiting).toBe(1)
    expect(view().notices).toEqual([{ kind: 'REMOVED' }])
    await wait(0)
    expect(last().body.choices).toEqual([['b', 2, 2, 1]])
  })

  it('an added and a corrected question', async () => {
    await open()
    await wait(45_000)
    const corrected = question('a', { text: 'new text', corrected: true })
    await last().answer(running({ tag: 'T2', questions: [corrected, three[1], three[2], question('d', { added: true })] }))
    expect(view().notices).toEqual([{ kind: 'ADDED' }])
    expect(view().questions[0]).toEqual(corrected)
  })
})

it('keeps only IDs and numbers on the device', async () => {
  await open()
  client.choose('a', 1)
  expect(Object.keys(localStorage)).toEqual([KEY])
  expect(localStorage.getItem(KEY)).toBe('[["a",1,1,1]]')
})
