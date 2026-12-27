import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import type { ChangeContext, Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { lockAttempt, writeAnswers } from '@/lib/db/queries/exam-attempts'
import { shareExamRow } from '@/lib/db/queries/exam-changes'
import {
  cancelExam, correctQuestion, removeQuestion, restoreExam, unpublishExam, updateExam, withdrawMakeup, type Settings,
} from '@/lib/exams'
import { openAttempt, saveAnswers, startAttempt, type AttemptState, type Choice } from '@/lib/exams/attempts'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { insist, saved } from '../academics/world'
import { content, newMakeup, NOVEMBER, published, result, school, type School } from '../exams/world'
import { waitingForLocks } from '../setup/locks'
import { admin, answersOf, at, attempt, begin, changeExam, openPage, running, student } from './world'

// Requests that arrive at the same moment (§5 of the design), with the real operations of admin

const ROUNDS = 8
const pick = <X>(list: X[]): X => list[Math.floor(Math.random() * list.length)]

async function exam(students = 1, questions = 3) {
  const s = await school(students)
  await published(s, questions)
  return { ...s, a: s.students[0] }
}
const settings: Settings = { ...NOVEMBER, name: null, shuffleQuestions: false, shuffleOptions: false }
const update = (ctx: ChangeContext, examId: string, seen: Settings, changes: Partial<Settings>, confirmed: string[] = []) =>
  updateExam(ctx, { examId, seen, wanted: { ...seen, ...changes }, confirmed })
const start = (ctx: ChangeContext, examId: string) => startAttempt(ctx, { examId, arrivedAt: ctx.clock(), intro: [] })

describe('starts', () => {
  it('20 of one student at once give one attempt and one entry (2.7, 9.1)', async () => {
    const x = await exam()
    const all = await Promise.all(Array.from({ length: 20 }, () => saved(start(student(x.a, at('09:00')), x.midterm))))
    expect(new Set(all.map(({ attemptId }) => attemptId)).size).toBe(1)
    expect(await db.examAttempt.count({ where: { examId: x.midterm } })).toBe(1)
    expect(await db.auditLog.count({ where: { action: 'exam_attempt_started', userId: x.a } })).toBe(1)
  })

  // The change of admin has no confirmation. So it is saved only when it was first, and otherwise it gets a warning.
  type Change = (s: School) => Promise<Outcome<unknown>>
  const cases: [string, string, Change, (s: School, attemptId: string | null) => Promise<unknown>, unknown][] = [
    ['cancelling', 'W31', (s) => cancelExam(admin(s, '09:01'), { examId: s.midterm, confirmed: [] }), async (_, id) => id, null],
    ['returning to a draft', 'exams.cannotUnpublish', (s) => unpublishExam(admin(s, '09:01'), { examId: s.midterm, confirmed: [] }), async (_, id) => id, null],
    ['a new duration', 'W29', (s) => update(admin(s, '09:01'), s.midterm, settings, { durationMinutes: 30 }),
      async (_, id) => (await attempt(id!)).endsAt, at('09:31')],
    ['removing a question', 'W28', async (s) => {
      const { id } = await db.examQuestion.findFirstOrThrow({ where: { examId: s.midterm } })
      return removeQuestion(admin(s, '09:01'), { examId: s.midterm, examQuestionId: id, take: true, confirmed: [] })
    }, async (_, id) => (await attempt(id!)).questionOrder.length, 2],
  ]
  it.each(cases)('and %s: one after the other (2.9)', async (_name, warned, change, look, afterChange) => {
    for (let round = 0; round < ROUNDS; round++) {
      const x = await exam()
      const [started, changed] = await Promise.all([start(student(x.a, at('09:01')), x.midterm), change(x)])
      const attemptId = started.success ? started.data.attemptId : null
      if (result(changed) === 'saved') expect(await look(x, attemptId)).toEqual(afterChange)
      else {
        expect([result(changed), attemptId !== null]).toEqual([warned, true])
        expect(await attempt(attemptId!)).toMatchObject({ endsAt: at('10:01'), questionOrder: { length: 3 } })
      }
    }
  })

  it('and the withdrawal of the makeup exam (9.5)', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const x = await exam()
      const makeupId = await newMakeup(x, x.a, at('13:00'), at('16:00'))
      const [started, withdrawn] = await Promise.all([
        start(student(x.a, at('13:01')), x.midterm), withdrawMakeup(admin(x, '13:01'), { makeupId, confirmed: [] }),
      ])
      expect([result(started), result(withdrawn)]).toEqual(started.success ? ['saved', 'W36'] : ['examTaking.over', 'saved'])
    }
  })

  it('of a makeup exam beside a save in the first attempt: it counts, or it is refused (9.3)', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const x = await exam()
      const { page, attemptId } = await begin(x.a, x.midterm, at('09:00'))
      await newMakeup(x, x.a, at('09:10'), at('12:00'))
      const now = student(x.a, at('09:20'))
      const [state] = await Promise.all([page.save(now, [page.choice(page.ids[0], 2)]), saved(start(now, x.midterm))])
      const first = await attempt(attemptId)
      expect(first).toMatchObject({ endKind: 'REPLACED', endsAt: at('09:20') })
      const isSaved = state.state === 'RUNNING'
      if (!isSaved) expect(state).toMatchObject({ state: 'ENDED', by: 'REPLACED', lost: 1 })
      expect(await answersOf(attemptId)).toEqual(isSaved ? { [page.ids[0]]: 2 } : {})
    }
  })
})

// The rounds above need luck to hit the right moment. These wait until the other request really waits.
describe('the locks', () => {
  it('a start, an opening and a save wait for a change of the exam, and see it (2.9)', async () => {
    const x = await exam(2)
    const [a, b] = x.students
    const { attemptId, page } = await begin(b, x.midterm, at('09:00'))
    const now = (id: string) => student(id, at('09:10'))
    let requests: Promise<unknown[]> | undefined
    await changeExam(admin(x, '09:10'), x.midterm, async (c) => {
      requests = Promise.all([
        start(now(a), x.midterm), saved(openAttempt(now(b), { attemptId, arrivedAt: at('09:10') })), page.save(now(b), [page.choice(page.ids[0], 1)]),
      ])
      await waitingForLocks(3)
      await c.tx.exam.update({ where: { id: x.midterm }, data: { cancelledAt: c.now } })
    })
    expect(await requests).toEqual([{ success: false, error: 'auth.forbidden' }, { state: 'CANCELLED' }, { state: 'CANCELLED' }])
    expect([await db.examAttempt.count({ where: { examId: x.midterm } }), await answersOf(attemptId)]).toEqual([1, {}])
  })

  it('no form of the ID lets a start pass a change that waits', async () => {
    const x = await exam(2)
    let starts: Promise<unknown> | undefined
    let change: Promise<unknown> | undefined
    await db.$transaction(async (tx) => {
      await shareExamRow(tx, x.midterm) // A start that is under way
      change = saved(insist((confirmed) => update(admin(x, '08:00'), x.midterm, settings, { durationMinutes: 70 }, confirmed)))
      await waitingForLocks(1)
      starts = Promise.all([x.midterm, x.midterm.toUpperCase()].map((id, i) => saved(start(student(x.students[i], at('09:00')), id))))
      await waitingForLocks(3)
    }, { timeout: 15_000 })
    await Promise.all([change, starts])
    const ends = await db.examAttempt.findMany({ where: { examId: x.midterm }, select: { endsAt: true } })
    expect(ends).toEqual(Array(2).fill({ endsAt: at('10:10') }))
  })

  it('a refused makeup request does not stop the exam of the others', async () => {
    const x = await exam()
    const send = (now: Date) => requestMakeup(student(x.a, now), { examId: x.midterm, reason: 'مرض' })
    await saved(send(at('09:00')))
    const late = await exam()
    await db.$transaction(async (tx) => {
      // Two saves that are under way. A change would wait for them, and every new save for the change
      for (const examId of [x.midterm, late.midterm]) await shareExamRow(tx, examId)
      expect(result(await send(at('09:01')))).toBe('makeups.alreadySent')
      const tooLate = requestMakeup(student(late.a, new Date('2026-11-11T12:00:00Z')), { examId: late.midterm, reason: 'مرض' })
      expect(result(await tooLate)).toBe('makeups.tooLate')
    }, { timeout: 15_000 })
  })

  it('the start of a makeup exam waits for a save, and ends the first attempt after it (9.3)', async () => {
    const x = await exam()
    const { attemptId, page } = await begin(x.a, x.midterm, at('09:00'))
    await newMakeup(x, x.a, at('09:10'), at('12:00'))
    let time = at('09:20')
    let started: Promise<unknown> | undefined
    await db.$transaction(async (tx) => {
      await lockAttempt(tx, attemptId, x.a)
      started = saved(start({ ...student(x.a, time), clock: () => time }, x.midterm))
      await waitingForLocks(1)
      time = at('09:22')
      await writeAnswers(tx, { id: attemptId, examId: x.midterm }, [page.choice(page.ids[0], 2)], at('09:21'))
    }, { timeout: 15_000 })
    await started
    expect(await attempt(attemptId)).toMatchObject({ endKind: 'REPLACED', endsAt: at('09:22') })
    expect(await answersOf(attemptId)).toEqual({ [page.ids[0]]: 2 })
  })
})

describe('one attempt', () => {
  it('two pages that open together get two numbers, and only the last one saves (6.7)', async () => {
    const x = await exam()
    const { attemptId } = await begin(x.a, x.midterm, at('09:00'))
    const now = student(x.a, at('09:05'))
    const pages = await Promise.all(Array.from({ length: 6 }, () => openPage(now, attemptId)))
    expect(pages.map((page) => page.page).sort()).toEqual([2, 3, 4, 5, 6, 7])
    const states = await Promise.all(pages.map((page) => page.save(now, [page.choice(page.ids[0], (page.page % 4) + 1)])))
    expect(states.map((state, i) => [pages[i].page, state.state]).filter(([, state]) => state === 'RUNNING')).toEqual([[7, 'RUNNING']])
    expect(await answersOf(attemptId)).toEqual({ [pages[0].ids[0]]: 4 })
  })

  it('a restore beside saves: refused ones are not saved, the others are (8.7)', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const x = await exam()
      const { page, attemptId } = await begin(x.a, x.midterm, at('09:00'))
      await saved(insist((confirmed) => cancelExam(admin(x, '09:05'), { examId: x.midterm, confirmed })))
      const now = student(x.a, at('09:10'))
      const [, ...states] = await Promise.all([
        saved(restoreExam(admin(x, '09:10'), { examId: x.midterm, confirmed: [] })), ...page.ids.map((id) => page.save(now, [page.choice(id, 3)])),
      ])
      const accepted = page.ids.filter((_, i) => (states[i] as AttemptState).state === 'RUNNING')
      expect(states.every((state) => ['RUNNING', 'CANCELLED'].includes((state as AttemptState).state))).toBe(true)
      expect(await answersOf(attemptId)).toEqual(Object.fromEntries(accepted.map((id) => [id, 3])))
    }
  })
})

const deadlocks = async () => {
  const [row] = await db.$queryRaw<{ n: number }[]>`SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
  return row.n
}

it('a storm: no confirmed choice is lost, nothing is accepted after the end, and no deadlock (3.2, 5.4, 16.6)', async () => {
  const x = await exam(24, 6)
  // Every look at the clock takes two seconds of the exam, so the deadline, the changes of admin and the saves fall together
  let time = at('09:00').getTime()
  const clock = () => new Date((time += 2000))
  const before = await deadlocks()
  const office = { ...admin(x, '09:00'), clock }

  const people = x.students.map(async (id, n) => {
    const ctx = { ...student(id, at('09:00')), clock }
    const { attemptId } = await saved(start(ctx, x.midterm))
    let page = running(await saved(openAttempt(ctx, { attemptId, arrivedAt: clock() })))
    const [ids, confirmed, lost, ends] = [page.questions!.map((q) => q.id), [] as Choice[], [] as Choice[], new Set<string>()]
    let place = 0
    await Promise.all(Array.from({ length: 30 }, async (_, i) => {
      await sleep(Math.random() * 2000)
      if (i % 10 === 9) {
        const state = await saved(openAttempt(ctx, { attemptId, arrivedAt: clock() }))
        if (state.state === 'RUNNING' && state.page! > page.page!) page = state
        return
      }
      const choice: Choice = [pick(ids), pick([1, 2, 3, 4]), page.page!, (place += 1)]
      const submit = n % 3 === 0 && i === 20
      const arrivedAt = clock()
      await sleep(Math.random() * 5) // Waits for a connection
      const state = await saved(saveAnswers(ctx, { attemptId, arrivedAt, page: page.page!, tag: page.tag, choices: [choice], submit }))
      if (state.state === 'ENDED') ends.add(state.at)
      const accepted = state.state === 'RUNNING' || (state.state === 'ENDED' && state.lost === 0)
      ;(accepted ? confirmed : lost).push(choice)
    }))
    return { attemptId, confirmed, lost, ends }
  })

  const staff = async () => {
    let seen = settings
    const change = async (next: () => Partial<Settings>) => {
      const changes = next()
      const answer = result(await insist((confirmed) => update(office, x.midterm, seen, changes, confirmed)))
      if (answer === 'saved') seen = { ...seen, ...changes }
      return answer
    }
    // Soon, but not before the duration fits. It is refused when this moment is over before admin gets the lock
    const endSoon = () => ({ endsAt: new Date(Math.max(clock().getTime() + 10 * 60_000, at('09:41').getTime())) })
    for (const next of [() => ({ durationMinutes: 25 }), () => ({ durationMinutes: 40 }), endSoon, () => ({ durationMinutes: 30 })]) {
      await sleep(250)
      let answer = await change(next)
      while (next === endSoon && answer === 'exams.endPassed') answer = await change(next)
      expect(answer).toBe('saved')
    }
    const [row] = await db.examQuestion.findMany({ where: { examId: x.midterm } })
    const fix = (confirmed: string[]) => correctQuestion(office, {
      examId: x.midterm, examQuestionId: row.id, seenVersion: 1, bankVersion: 1, addAnyway: true, content: fixed, confirmed,
    }) as Promise<Outcome<unknown>>
    const fixed = content()
    expect(result(await insist(fix))).toBe('saved')
    await saved(insist((confirmed) => cancelExam(office, { examId: x.midterm, confirmed })))
    await sleep(50)
    await saved(restoreExam(office, { examId: x.midterm, confirmed: [] }))
    await sleep(400)
    expect(await change(() => ({ endsAt: at('12:00') }))).toBe('saved')
  }
  const [students] = await Promise.all([Promise.all(people), staff()])

  let [accepted, refused] = [0, 0]
  for (const { attemptId, confirmed, lost, ends } of students) {
    const row = await db.examAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true } })
    const saves = new Map(row.answers.map((answer) => [answer.questionId, answer]))
    for (const [question, option, page, place] of confirmed) {
      const answer = saves.get(question)!
      // This choice, or a newer one of the same student
      expect(answer.page > page || (answer.page === page && answer.place >= place)).toBe(true)
      if (answer.page === page && answer.place === place) expect(answer.optionKey).toBe(option)
    }
    for (const [question, , page, place] of lost) {
      const answer = saves.get(question)
      expect(answer?.page === page && answer.place === place).toBe(false)
    }
    for (const { savedAt } of row.answers) expect(savedAt.getTime()).toBeLessThanOrEqual(row.endsAt.getTime())
    // Once ended, always the same end, also after admin gave more time
    expect([...ends]).toEqual(ends.size ? [row.endsAt.toISOString()] : [])
    accepted += confirmed.length
    refused += lost.length
  }
  expect(accepted).toBeGreaterThan(50)
  expect(refused).toBeGreaterThan(10)
  await sleep(1500) // PostgreSQL counts with a delay
  expect((await deadlocks()) - before).toBe(0)
}, 60_000)
