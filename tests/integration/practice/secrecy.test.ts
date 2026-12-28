import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ChangeContext, Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { savePractice } from '@/lib/practice/operations'
import { reportQuestion } from '@/lib/practice/report-question'
import { codes, saved } from '../academics/world'
import { hidesAnswers } from '../exams/secrets'
import { newExam, published, publish, putIn, school, T, type School } from '../exams/world'
import { waitingForLocks } from '../setup/locks'
import { after, bank, everythingOf, HOUR, listOf, made, make, NOW, pageOf, questionsOf, resultOf, save, student } from './world'

// Every page, action and route of this spec that answers a student adds its response here.

const whole = (value: unknown) => inspect(value, { depth: null, maxArrayLength: null, maxStringLength: null })
type Responses = Record<string, () => Promise<unknown>>

/** A student with a submitted and an unfinished practice exam of the same bank */
async function world(questions = 5) {
  const s = await school(1)
  const [id] = s.students
  const ids = await bank(s, questions)
  const done = await made(id, s.subjectId)
  await saved(save(id, done, [[1, 1], [2, 2]], true))
  const open = await made(id, s.subjectId)
  await saved(save(id, open, [[1, 1], [2, 3]])) // The same again as below
  return { s, id, ids, done, open }
}
type World = Awaited<ReturnType<typeof world>>
const report = (ctx: ChangeContext, practiceExamId: string, text: string, place = 1) => reportQuestion(ctx, { practiceExamId, place, text })

/** What the student can get before the submission, without changing anything */
const beforeSubmission = ({ s, id, open }: World): Responses => {
  const fixed = randomUUID()
  return {
    'the page with the questions': () => pageOf(id, open),
    'the list': () => listOf(id),
    'the result page of an unfinished one': () => resultOf(id, open),
    'a saved answer': () => save(id, open, [[1, 1], [2, 3]]),
    'a place that does not exist': () => save(id, open, [[9, 1]]),
    'a report before the submission': () => report(student(id), open, 'خطأ'),
    'creating another one': () => make(student(id), s.subjectId, { id: fixed }),
    'creating with more questions than the bank has': () => make(student(id), s.subjectId, { id: fixed, count: 30 }),
  }
}

describe('nothing says that a question is in an exam or hidden (4.4, 7.6)', () => {
  let w: World
  let before: string[]
  let all: Responses
  beforeAll(async () => {
    w = await world()
    all = {
      ...beforeSubmission(w),
      'the result': () => resultOf(w.id, w.done),
      'a report without a text': () => report(student(w.id), w.done, ' '),
      'a second submission': () => save(w.id, w.done, [], true),
    }
    before = await answers()
  })
  const answers = async () => {
    const found: string[] = []
    for (const response of Object.values(all)) found.push(whole(await response()))
    return found
  }

  it.each<[string, () => Promise<unknown>]>([
    ['are in a draft', () => putIn(w.s.midterm, w.ids[0])],
    ['are in a demo exam', async () => {
      const demo = await newExam(w.s.offeringId)
      await putIn(demo, w.ids[1])
      await publish(demo)
    }],
    ['are in a published exam', async () => {
      await putIn(w.s.midterm, w.ids[1])
      await publish(w.s.midterm)
    }],
  ])('when questions %s', async (_name, change) => {
    await change()
    expect(await answers()).toEqual(before)
  })

  it('when one is hidden: only new practice exams have it no more, whatever the exams have', async () => {
    const [hidden] = w.ids
    await db.question.update({ where: { id: hidden }, data: { hiddenAt: NOW } })
    const names = Object.keys(all)
    const now = await answers()
    // Now 4 questions are left, so creating answers with another text. Nothing else changes
    const changed = names.filter((_, i) => now[i] !== before[i])
    expect(changed).toEqual(['creating another one', 'creating with more questions than the bank has'])
    expect(codes(await make(student(w.id), w.s.subjectId))).toBe('practice.notEnough')
    const extra = await bank(w.s, 1)
    const next = await questionsOf(await made(w.id, w.s.subjectId, NOW, { ends: w.open }))
    expect(next.toSorted()).toEqual([...w.ids.slice(1), ...extra].sort())
  })
})

describe('nothing says before the submission whether an answer is right (7.5)', () => {
  let w: World
  beforeAll(async () => {
    w = await world()
  })

  it.each(Object.keys(beforeSubmission({ s: {} } as World)))('%s', async (name) => {
    expect(await hidesAnswers(beforeSubmission(w)[name])).toBe(true)
  })

  it('the test finds the correct answers in the result', async () => {
    expect(await hidesAnswers(() => resultOf(w.id, w.done))).toBe(false)
  })

  it('no response has the ID of a question or words about its answer, and the submission has no score', async () => {
    const texts = [...Object.values(beforeSubmission(w)), () => resultOf(w.id, w.done)]
    for (const response of texts) for (const id of w.ids) expect(whole(await response())).not.toContain(id)
    expect(whole(await pageOf(w.id, w.open))).not.toMatch(/correct|right|difficulty|version|hidden|exam|EASY|MEDIUM|HARD/i)
    expect(await save(w.id, w.open, [], true)).toEqual({ success: true, data: { state: 'SUBMITTED' } })
  })
})

describe('an open exam (2.5, 7.7, 7.8)', () => {
  const [START, END] = [T('11-10T09:00'), T('11-10T12:00')]
  const EARLIER = after(-2 * HOUR, START)
  let s: School
  let id: string
  let done: string
  let open: string
  beforeAll(async () => {
    s = await school(1)
    ;[id] = s.students
    await bank(s, 6)
    done = await made(id, s.subjectId, EARLIER)
    await saved(save(id, done, [[1, 1]], true, EARLIER))
    open = await made(id, s.subjectId, EARLIER)
    await saved(save(id, open, [[1, 1]], false, EARLIER))
    await published(s, 2)
  })

  type Change = (ctx: ChangeContext) => Promise<Outcome<unknown>>
  const changes = (): Record<string, Change> => ({
    create: (ctx) => make(ctx, s.subjectId, { ends: open }),
    'create again': (ctx) => make(ctx, s.subjectId, { id: open }),
    answer: (ctx) => savePractice(ctx, { id: open, answers: [[2, 2]], submit: false }),
    submit: (ctx) => savePractice(ctx, { id: open, answers: [[2, 2]], submit: true }),
    'submit again': (ctx) => savePractice(ctx, { id: done, answers: [], submit: true }),
    report: (ctx) => report(ctx, done, 'خطأ'),
  })
  const REFUSED = {
    success: false, error: 'practice.openExam', field: undefined,
    params: { exam: 'امتحان نصفي', date: expect.any(String), time: expect.any(String) },
  }

  it.each([['the first', START], ['the last', after(-1, END)]])('saves and shows nothing in its subject at %s millisecond', async (_name, now) => {
    const before = await everythingOf(id)
    const outcomes: Outcome<unknown>[] = []
    for (const change of Object.values(changes())) outcomes.push(await change(student(id, now)))
    for (const outcome of outcomes) expect(outcome).toEqual(REFUSED)
    expect(await everythingOf(id)).toEqual(before)

    const pages = [await pageOf(id, open, now), await pageOf(id, done, now), await resultOf(id, open, now), await resultOf(id, done, now)]
    for (const page of pages) expect(page).toEqual({ state: 'CLOSED', exam: expect.objectContaining({ examId: s.midterm, endsAt: END }) })
    const list = await listOf(id, now)
    expect(list.submitted.items.map(({ score }) => score)).toEqual([null])
    const everything = whole([outcomes, pages, list])
    for (const { text, options } of await db.questionVersion.findMany()) {
      for (const secret of [text, ...options]) expect(everything).not.toContain(secret)
    }
  })

  it.each(['create', 'answer', 'submit', 'report'])('refuses a request that waited for the lock over the start: %s', async (name) => {
    const before = await everythingOf(id)
    let now = after(-1, START)
    let waiting: Promise<Outcome<unknown>> | undefined
    await db.$transaction(async (tx) => {
      await waitForKeys(tx, [`practice:${id}`])
      waiting = changes()[name]({ ...student(id), clock: () => now })
      await waitingForLocks(1)
      now = START
    })
    expect(await waiting).toEqual(REFUSED)
    expect(await everythingOf(id)).toEqual(before)
  })

  it('gives everything back at its end (2.7)', async () => {
    expect(await pageOf(id, open, END)).toMatchObject({ state: 'OPEN', questions: { length: 5 } })
    expect(await resultOf(id, done, END)).toMatchObject({ state: 'SUBMITTED', questions: { length: 5 } })
    expect((await listOf(id, END)).submitted.items.map(({ score }) => score)).toEqual([expect.any(Number)])
    expect(codes(await changes().submit(student(id, END)))).toBe('saved')
  })
})
