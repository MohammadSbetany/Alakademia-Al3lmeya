import { appendFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { examResults, studentResult } from '@/lib/db/queries/exam-results'
import { examSize, openExams, ownExam, ownExamPage } from '@/lib/db/queries/own-exams'
import { openAttempt, saveAnswers, type Choice } from '@/lib/exams/attempts'
import { correctQuestion } from '@/lib/exams/operations'
import { content, ok, published, result, running as runningClock, school, T } from '../exams/world'
import { admin, attempt, begin, change, makeup, page, start, student, yes } from './help'

const at = (time: string) => T(`11-10T${time}`)
const say = (x: string) => { appendFileSync('measurements.txt', `${x}\n`); console.log(x) }
const deadlocks = async () => Number((await db.$queryRaw<{ n: bigint }[]>`SELECT deadlocks AS n FROM pg_stat_database WHERE datname = current_database()`)[0].n)

describe('parallel requests', () => {
  it('20 starts of one student at once make one attempt', async () => {
    const s = await school(1); await published(s)
    const all = await Promise.all(Array.from({ length: 20 }, () => start(student(s.students[0], runningClock(at('09:00'))), s.midterm)))
    expect(new Set(all.map((r) => ok(r).attemptId)).size).toBe(1)
    expect(await db.auditLog.count({ where: { action: 'exam_attempt_started', userId: s.students[0] } })).toBe(1)
  })

  it('saves in any order, two pages, a submission, a deadline and changes of admin', async () => {
    const s = await school(24), questions = 6; await published(s, questions)
    const clock = runningClock(at('09:00')), before = await deadlocks()
    const any = <X>(a: X[]) => a[Math.floor(Math.random() * a.length)]
    let late = 0, accepted = 0, otherPage = 0
    const people = Promise.all(s.students.map(async (id, n) => {
      const ctx = student(id, clock), attemptId = ok(await start(ctx, s.midterm)).attemptId
      const confirmed: Choice[] = [], ends = n % 2 === 0
      let last = await page(ctx, attemptId), finished = false
      await Promise.all(Array.from({ length: 40 }, async (_, i) => {
        await new Promise((r) => setTimeout(r, Math.random() * 1500))
        if (i === 20) { last = await page(ctx, attemptId).catch(() => last); return }
        const p = last, choices = [p.choice(any(p.questions).id, 1 + i % 4)]
        const sent = i === 35 && ends
        const r = await saveAnswers(ctx, { attemptId, arrivedAt: clock(), page: p.number, tag: p.tag, choices, submit: sent })
        const state = ok(r)
        if (state.state === 'RUNNING' || (sent && state.state === 'ENDED' && state.lost === 0 && !finished)) { confirmed.push(...choices); accepted++ }
        if (state.state === 'ENDED') { finished = true; late += state.lost }
        if (state.state === 'OTHER_PAGE') otherPage++
      }))
      // What was confirmed as saved is there, or something newer of the same student
      const rows = await db.examAnswer.findMany({ where: { attemptId } }), a = await attempt(attemptId)
      for (const [q, option, pg, place] of confirmed) {
        const row = rows.find((x) => x.questionId === q)!
        expect(row.page > pg || (row.page === pg && row.place >= place)).toBe(true)
        if (row.page === pg && row.place === place) expect(row.optionKey).toBe(option)
      }
      for (const row of rows) expect(row.savedAt.getTime()).toBeLessThan(a.endsAt.getTime() + 1)
      expect(a.endKind).toBe(ends ? 'SUBMITTED' : null)
    }))
    const staff = (async () => { for (const [i, durationMinutes] of [50, 40, 55, 45].entries()) {
      await new Promise((r) => setTimeout(r, 250))
      await change(s, clock() , { durationMinutes })
      if (i === 1) { const [row] = await db.examQuestion.findMany({ where: { examId: s.midterm } }), c = content()
        await yes((confirmed) => correctQuestion(admin(s, clock()), { examId: s.midterm, examQuestionId: row.id, seenVersion: 1, content: c, alsoInBank: true, addAnyway: true, confirmed }) as any) }
    } })()
    await people; await staff
    await new Promise((r) => setTimeout(r, 1200))
    const found = (await deadlocks()) - before
    say(`parallel saves: ${accepted} confirmed, ${otherPage} refused for another page, ${late} after the submission, deadlocks ${found}`)
    expect(found).toBe(0)
    // The changed duration reached every running attempt
    const e = await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })
    for (const a of await db.examAttempt.findMany({ where: { examId: s.midterm, endKind: null } })) expect(a.endsAt.getTime() - a.startedAt.getTime()).toBe(e.durationMinutes! * 60_000)
  })
})

describe('secrecy (Requirement 13)', () => {
  const otherAnswers = () => db.$transaction([
    db.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`,
    db.$executeRaw`UPDATE answer_keys SET correct_key = correct_key % 4 + 1, difficulty = CASE difficulty WHEN 'EASY' THEN 'MEDIUM'::"Difficulty" WHEN 'MEDIUM' THEN 'HARD' ELSE 'EASY' END`,
    db.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`,
  ])
  /** 13.4: turns the order of the questions and of the options round, and keeps the keys with their texts */
  const otherOrder = () => db.$transaction([
    db.$executeRaw`UPDATE exam_questions SET position = 1000 - position`,
    db.$executeRaw`ALTER TABLE question_versions DISABLE TRIGGER refuse_update`,
    db.$executeRaw`UPDATE question_versions SET options = ARRAY[options[4], options[3], options[2], options[1]], option_keys = ARRAY[option_keys[4], option_keys[3], option_keys[2], option_keys[1]]`,
    db.$executeRaw`ALTER TABLE question_versions ENABLE TRIGGER refuse_update`,
  ])
  async function same(response: () => Promise<unknown>, change: () => Promise<unknown>, times: number) {
    const all = new Set<string>()
    for (let i = 0; i < times; i++) { all.add(JSON.stringify(await response())); await change() }
    return all.size === 1
  }

  it('responses to a student do not change with the correct answers or the original order', async () => {
    const s = await school(3); await published(s, 6); const [a, b, c] = s.students
    await change(s, T('11-02T08:00'), { shuffleQuestions: true, shuffleOptions: true })
    const x = await begin(a, s.midterm, at('09:00')), y = await begin(b, s.midterm, at('09:00')), now = student(a, at('09:05'))
    const choices = x.page.questions.map((q) => x.page.choice(q.id, 1))
    await y.page.save(student(b, at('09:05')), [], true)
    // Two that were added at the same time: their order must not show the order of the exam
    const more = await published(s, 2, (await db.exam.findFirstOrThrow({ where: { offeringId: s.offeringId, type: 'FINAL' } })).id)
    const { addQuestions } = await import('@/lib/exams/operations')
    await yes((confirmed) => addQuestions(admin(s, at('09:04')), { examId: s.midterm, questionIds: more, confirmed }))
    // The page number goes up with each opening. It is no part of the content
    const open = async () => { const r = ok(await openAttempt(now, { attemptId: x.attemptId, arrivedAt: at('09:05'), loginAt: null })); return { ...r, page: 0 } }
    const save = async (submit: boolean) => { const p = await attempt(x.attemptId); return saveAnswers(now, { attemptId: x.attemptId, arrivedAt: at('09:05'), page: p.pageNumber, tag: 'old', choices, submit }) }
    const responses: Record<string, () => Promise<unknown>> = {
      list: async () => [await ownExamPage(db, a, 'NOW', 1, at('09:05')), await ownExamPage(db, b, 'PAST', 1, at('09:05')), await ownExamPage(db, c, 'NEXT', 1, at('08:00'))],
      'exam page': async () => [await ownExam(db, a, s.midterm, at('09:05')), await examSize(db, s.midterm), await openExams(db, a, at('09:05'))],
      'result too early': async () => [await studentResult(db, s.midterm, b, at('11:00')), await studentResult(db, s.midterm, b, new Date(T('11-11T12:00').getTime() - 1))],
      open, save: () => save(false), 'wrong question': () => x.page.send(now, [[randomUUID(), 1, 1, 1]]),
      'another student': () => saveAnswers(student(c, at('09:05')), { attemptId: x.attemptId, arrivedAt: at('09:05'), page: 1, tag: '', choices, submit: true }),
      'start again': () => start(now, s.midterm), 'after the submission': () => y.page.send(student(b, at('09:06')), choices),
    }
    for (const [name, response] of Object.entries(responses)) {
      expect([name, await same(response, otherAnswers, 4), await same(response, otherOrder, 2)]).toEqual([name, true, true])
    }
    // The test finds real leaks: the result for staff, and an order that is not shuffled
    expect(await same(async () => examResults(db, [s.midterm], [a], T('11-12T09:00')), otherAnswers, 4)).toBe(false)
    expect(await same(async () => (await import('@/lib/db/queries/exam-view')).studentQuestions(db, s.midterm), otherOrder, 2)).toBe(false)
    // An ID of a draft and an ID that does not exist
    const draft = await db.exam.create({ data: { offeringId: s.offeringId, type: 'DEMO', name: 'x', percentage: 0, createdAt: at('08:00') } })
    expect(await start(now, draft.id)).toEqual(await start(now, randomUUID()))
    // Nothing of the content in the audit log
    const logs = JSON.stringify(await db.auditLog.findMany({ where: { action: { startsWith: 'exam_attempt' } } }))
    for (const q of x.page.questions) expect(logs.includes(q.text) || logs.includes(q.id)).toBe(false)
  })

  it('with a makeup exam nobody sees results early (11.4)', async () => {
    const s = await school(2); await published(s); const [a, b] = s.students
    await makeup(s, at('13:00'), a, '11-12T09:00', '11-12T12:00')
    const see = async (id: string, now: string) => (await studentResult(db, s.midterm, id, T(now))) !== null
    expect([await see(b, '11-12T11:59'), await see(b, '11-12T12:00')]).toEqual([false, true])
    const x = await begin(a, s.midterm, T('11-12T09:00')); await x.page.save(student(a, T('11-12T09:10')), [], true)
    expect([await see(a, '11-12T09:11'), await see(a, '11-12T12:00')]).toEqual([false, true])
    // A second makeup exam after the release hides them again, only for this student
    await makeup(s, T('11-13T08:00'), a, '11-14T09:00', '11-14T12:00')
    expect([await see(a, '11-13T09:00'), await see(b, '11-13T09:00'), await see(a, '11-14T12:00')]).toEqual([false, true, true])
  })
})
