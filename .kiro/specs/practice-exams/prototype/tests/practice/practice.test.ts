import { appendFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { addQuestions, createExam, removeQuestion } from '@/lib/exams/operations'
import { editQuestion, setHidden } from '@/lib/question-bank/operations'
import { reportQuestion, setReportsClosed } from '@/lib/practice'
import { reportPage } from '@/lib/db/queries/question-reports'
import type { Outcome } from '@/lib/academics/change'
import { toColumn } from '@/lib/academics/calendar'
import { as, content, ok, published, question, school, T, user } from '../exams/world'
import { banks, errorOf, idsOf, later, LIMIT, listOf, made, make, NOW, pageOf, resultOf, save } from './help'

const DURING = T('11-10T10:00')
const bank = async (s: Awaited<ReturnType<typeof school>>, n: number) => {
  const ids: string[] = []
  for (let i = 0; i < n; i++) ids.push(await question(as(s.admin, 'ADMIN', NOW), s.subjectId))
  return ids
}
const toDraft = (s: { admin: string }, examId: string, questionIds: string[], now = NOW) =>
  addQuestions(as(s.admin, 'ADMIN', now), { examId, questionIds, confirmed: [] })

describe('secrecy', () => {
  it('a question that enters an exam closes older practice exams, and nothing says that it was not simply hidden', async () => {
    const s = await school(2), ids = await bank(s, 5) // Every practice exam has all five
    const stories = []
    for (const [i, how] of (['hidden', 'exam'] as const).entries()) {
      const id = s.students[i]
      const done = await made(id, s.subjectId); ok(await save(id, done, [[1, 1]], true))
      const open = await made(id, s.subjectId)
      expect((await resultOf(id, done) as { details: object }).details).toHaveProperty('questions')
      expect((await pageOf(id, open))!.state).toBe('OPEN')
      let undo: () => Promise<unknown>
      if (how === 'hidden') {
        ok(await setHidden(as(s.admin, 'ADMIN', NOW), { id: ids[2], hidden: true }))
        undo = () => setHidden(as(s.admin, 'ADMIN', NOW), { id: ids[2], hidden: false })
      } else {
        ok(await toDraft(s, s.midterm, [ids[3]]))
        const row = await db.examQuestion.findFirstOrThrow({ where: { examId: s.midterm } })
        undo = () => removeQuestion(as(s.admin, 'ADMIN', NOW), { examId: s.midterm, examQuestionId: row.id, take: true, confirmed: [] })
      }
      const result = await resultOf(id, done) as { details: unknown; correct: number }
      const report = await reportQuestion(as(id, 'STUDENT', NOW), { practiceExamId: done, place: 1, text: 'خطأ' })
      const list = await listOf(id)
      stories.push(JSON.stringify([await pageOf(id, open), await save(id, open, [[1, 1]]), await save(id, open, [], true), result.details, report,
        await make(as(id, 'STUDENT', NOW), s.subjectId), list.unfinished, list.submitted.length, list.total]))
      const row = await db.practiceExam.findUniqueOrThrow({ where: { id: open } })
      expect([row.submittedAt, row.correct, result.details]).toEqual([null, null, 'GONE'])
      ok(await undo() as never)
      expect((await pageOf(id, open))!.state).toBe('OPEN') // 3.7 says WHILE
    }
    expect(stories[0]).toBe(stories[1])
    expect(stories[0]).toContain('practice.over')
    expect(stories[0]).not.toContain(ids[2])
  })

  it('also finds the text of an old version, and a near-copy', async () => {
    const s = await school(1), [first] = await bank(s, 5), id = s.students[0]
    const open = await made(id, s.subjectId)
    const old = (await db.questionVersion.findFirstOrThrow({ where: { questionId: first } })).text
    ok(await editQuestion(as(s.admin, 'ADMIN', NOW), { id: first, seenVersion: 1, content: content('نص جديد تمامًا'), addAnyway: true }))
    expect((await pageOf(id, open))!.state).toBe('OPEN') // 3.8: an edit alone changes nothing
    const copy = await question(as(s.admin, 'ADMIN', NOW), s.subjectId, content(`${old} `.replace(' ', '  ') + 'َ'))
    expect((await pageOf(id, open))!.state).toBe('OPEN')
    ok(await toDraft(s, s.midterm, [copy]))
    expect((await pageOf(id, open))!.state).toBe('OVER')
  })

  it('new practice exams never contain a question of a draft, a demo exam or a published exam', async () => {
    const s = await school(1), ids = await bank(s, 30), id = s.students[0]
    const demo = ok(await createExam(as(s.admin, 'ADMIN', NOW), { id: randomUUID(), offeringId: s.offeringId, name: 'تجريبي', type: 'DEMO', percentage: null })).id
    ok(await toDraft(s, demo, ids.slice(0, 5)))
    const inMidterm = await published(s, 5), secret = new Set([...ids.slice(0, 5), ...inMidterm])
    let last: string | null = null
    for (let i = 0; i < 15; i++) {
      last = await made(id, s.subjectId, 20, NOW, last)
      expect((await idsOf(last)).filter((q) => secret.has(q))).toEqual([])
    }
    expect(ok(await make(as(id, 'STUDENT', NOW), s.subjectId, 30, last))).toEqual({ ask: 'FEWER', count: 25 })
    expect((await idsOf(await made(id, s.subjectId, 5, T('11-12T12:00'), last))).length).toBe(5)
  })

  it('at the same moment: a practice exam is created or submitted, and its question enters an exam', async () => {
    const s = await school(24), ids = await bank(s, 5), seen = { before: 0, after: 0, submitted: 0, refused: 0 }
    const row = async () => db.examQuestion.findFirst({ where: { examId: s.midterm, state: 'IN' } })
    for (const [i, id] of s.students.entries()) {
      const creates = i % 2 === 0, open = creates ? null : await made(id, s.subjectId), wait = () => new Promise((r) => setTimeout(r, Math.random() * 12))
      const [mine] = await Promise.all([
        wait().then((): Promise<Outcome<unknown>> => creates ? make(as(id, 'STUDENT', NOW), s.subjectId) : save(id, open!, [[1, 1]], true)),
        wait().then(async () => ok(await toDraft(s, s.midterm, [ids[i % 5]]))),
      ])
      if (creates) {
        if (mine.success) { seen.before++; expect((await pageOf(id, (mine.data as { id: string }).id))!.state).toBe('OVER') }
        else { seen.after++; expect(errorOf(mine)).toBe('practice.notEnough') }
      } else {
        const p = await db.practiceExam.findUniqueOrThrow({ where: { id: open! } })
        if (mine.success) { seen.submitted++; expect((await resultOf(id, open!) as { details: unknown }).details).toBe('GONE') }
        else { seen.refused++; expect([errorOf(mine), p.correct]).toEqual(['practice.over', null]) }
      }
      ok(await removeQuestion(as(s.admin, 'ADMIN', NOW), { examId: s.midterm, examQuestionId: (await row())!.id, take: true, confirmed: [] }))
    }
    appendFileSync('measurements.txt', `same moment ${JSON.stringify(seen)}\n`)
  })

  it('no response before the submission changes when only the correct answers change', async () => {
    const s = await school(1), id = s.students[0]; await bank(s, 6)
    const done = await made(id, s.subjectId); ok(await save(id, done, [[1, 1], [2, 2]], true))
    const open = await made(id, s.subjectId)
    const other = () => db.$transaction([
      db.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`,
      db.$executeRaw`UPDATE answer_keys SET correct_key = correct_key % 4 + 1, difficulty = CASE difficulty WHEN 'EASY' THEN 'MEDIUM'::"Difficulty" WHEN 'MEDIUM' THEN 'HARD' ELSE 'EASY' END`,
      db.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`,
    ])
    const saysNothing = async (response: () => Promise<unknown>) => {
      const all = new Set<string>()
      for (let i = 0; i < 4; i++) { all.add(JSON.stringify(await response())); await other() }
      return all.size === 1
    }
    const fixed = randomUUID()
    for (const [name, response] of Object.entries<() => Promise<unknown>>({
      page: () => pageOf(id, open), list: () => listOf(id), result: () => resultOf(id, open),
      save: () => save(id, open, [[1, 1], [2, 3]]), 'wrong place': () => save(id, open, [[9, 1]]),
      'create asks': async () => { const r = ok(await make(as(id, 'STUDENT', NOW), s.subjectId, 5, null, fixed)); return r },
    })) expect([name, await saysNothing(response)]).toEqual([name, true])
    expect(await saysNothing(() => resultOf(id, done))).toBe(false) // The test finds an answer
    expect(ok(await save(id, open, [[1, 1]], true))).toEqual({ state: 'SUBMITTED' }) // No score here
    const text = JSON.stringify(await pageOf(id, await made(id, s.subjectId)))
    for (const q of await db.question.findMany({ select: { id: true } })) expect(text).not.toContain(q.id)
    expect(text).not.toMatch(/correct|difficulty|version|EASY|MEDIUM|HARD/)
  })
})

describe('an open exam, and permissions', () => {
  it('closes only its subject, only for its students, and not for a demo exam', async () => {
    const s = await school(1), id = s.students[0]; await bank(s, 12)
    const mine = await made(id, s.subjectId, 5, later(-2, DURING))
    await published(s, 3) // 09:00 to 12:00
    const other = await banks(1, 0) // A student without this offering, in another class
    const k2 = await db.enrollment.findFirstOrThrow({ where: { studentId: other.studentId } })
    const second = await db.offering.findUniqueOrThrow({ where: { id: k2.offeringId } })
    await db.offering.update({ where: { id: second.id }, data: { subjectId: s.subjectId } })
    expect(errorOf(await make(as(id, 'STUDENT', DURING), s.subjectId, 5, mine))).toBe('practice.openExam')
    expect((await pageOf(id, mine, DURING))!.state).toBe('CLOSED')
    expect(errorOf(await save(id, mine, [[1, 1]], true, DURING))).toBe('practice.openExam')
    expect((await listOf(id, DURING)).unfinished.length).toBe(1)
    expect(errorOf(await make(as(other.studentId, 'STUDENT', DURING), s.subjectId))).toBe('saved') // 2.6
    expect((await pageOf(id, mine, T('11-10T12:00')))!.state).toBe('OPEN') // 2.7
    // The same exam as a demo exam closes nothing
    await db.$executeRaw`UPDATE exams SET type = 'DEMO', name = 'تجريبي', percentage = 0 WHERE id = ${s.midterm}::uuid`
    expect((await pageOf(id, mine, DURING))!.state).toBe('OPEN')
  })

  it('gives one answer for a foreign ID, an unknown ID and a subject by mistake', async () => {
    const a = await banks(1, 6), b = await banks(1, 0), mine = await made(a.studentId, a.subjects[0]), ghost = randomUUID()
    const tries = (student: string, id: string) => Promise.all([pageOf(student, id), resultOf(student, id), save(student, id, [[1, 1]]), save(student, id, [], true),
      reportQuestion(as(student, 'STUDENT', NOW), { practiceExamId: id, place: 1, text: 'خطأ' })])
    const unknown = JSON.stringify(await tries(b.studentId, ghost))
    expect(JSON.stringify(await tries(b.studentId, mine))).toBe(unknown)
    for (const subjectId of [a.subjects[0], ghost]) expect(errorOf(await make(as(b.studentId, 'STUDENT', NOW), subjectId))).toBe('auth.actionForbidden')
    expect(errorOf(await make(as(b.studentId, 'STUDENT', NOW), b.subjects[0], 5, null, mine))).toBe('auth.actionForbidden')
    for (const role of ['ADMIN', 'TEACHER'] as const) expect(errorOf(await make(as(await user(role), role, NOW), a.subjects[0]))).toBe('auth.actionForbidden')
    const action = await db.studentAction.create({ data: { studentId: a.studentId, recordedById: a.admin, createdAt: NOW } })
    await db.classMembership.update({ where: { id: a.membershipId }, data: { mistakeActionId: action.id } })
    expect(JSON.stringify(await tries(a.studentId, mine))).toBe(unknown)
    expect((await listOf(a.studentId)).subjects).toEqual([])
  })
})

describe('limits in parallel', () => {
  it('50 on one day, one unfinished for each subject, one row for a request that is sent twice', async () => {
    const s = await banks(6, 6), me = as(s.studentId, 'STUDENT', NOW), day = toColumn('2026-11-01')
    await db.practiceExam.createMany({ data: Array.from({ length: LIMIT - 3 }, (_, i) => ({
      id: randomUUID(), studentId: s.studentId, subjectId: s.subjects[0], day, dayNumber: i + 1, questionCount: 5, createdAt: NOW, submittedAt: NOW, correct: 1 })) })
    const twice = randomUUID()
    const all = await Promise.all([make(me, s.subjects[0], 5, null, twice), make(me, s.subjects[0], 5, null, twice), make(me, s.subjects[0], 5, null, twice),
      ...s.subjects.flatMap((x) => [make(me, x), make(me, x), make(me, x)])])
    expect(await db.practiceExam.count({ where: { studentId: s.studentId, day } })).toBe(LIMIT)
    expect(await db.practiceExam.count({ where: { studentId: s.studentId, submittedAt: null, replacedAt: null } })).toBe(3)
    expect(new Set(all.map(errorOf))).toEqual(new Set(['saved', 'practice.dayLimit']))
    // 23:59 in Hebron is still the same day, 00:00 is the next one
    const free = s.subjects.at(-1)!, old = await db.practiceExam.findFirst({ where: { studentId: s.studentId, subjectId: free, submittedAt: null } })
    expect(errorOf(await make(as(s.studentId, 'STUDENT', new Date('2026-11-01T21:59:59Z')), free, 5, old?.id))).toBe('practice.dayLimit')
    expect(errorOf(await make(as(s.studentId, 'STUDENT', new Date('2026-11-01T22:00:00Z')), free, 5, old?.id))).toBe('saved')
  })

  it('a submission and answers at the same time, and reports', async () => {
    const s = await banks(1, 5), id = await made(s.studentId, s.subjects[0]), me = as(s.studentId, 'STUDENT', NOW)
    const keys = await db.$queryRaw<{ place: number; key: number }[]>`SELECT p.place, k.correct_key AS key FROM practice_questions p JOIN answer_keys k ON k.question_id = p.question_id AND k.number = p.version WHERE p.practice_exam_id = ${id}::uuid`
    const right = keys.map((k): [number, number] => [k.place, k.key]), wrong = keys.map((k): [number, number] => [k.place, k.key % 4 + 1])
    const all = await Promise.all([save(s.studentId, id, right, true), save(s.studentId, id, wrong, true), ...right.map((a) => save(s.studentId, id, [a]))])
    expect(all.slice(0, 2).map(errorOf)).toEqual(['saved', 'saved'])
    const before = JSON.stringify(await resultOf(s.studentId, id))
    expect(errorOf(await save(s.studentId, id, wrong))).toBe('academics.staleData')
    expect(JSON.stringify(await resultOf(s.studentId, id))).toBe(before)
    const row = await db.practiceExam.findUniqueOrThrow({ where: { id }, include: { questions: true } })
    expect(row.correct).toBe(row.questions.filter((q) => right.some(([p, k]) => p === q.place && k === q.optionKey)).length)

    const report = (place: number) => reportQuestion(me, { practiceExamId: id, place, text: 'الإجابة خطأ' })
    expect((await Promise.all([report(1), report(1), report(1), report(2)])).map(errorOf).sort()).toEqual(['questionReports.already', 'questionReports.already', 'saved', 'saved'])
    const q = row.questions.find((x) => x.place === 1)!.questionId
    const { entries } = await reportPage(db, { closed: false, subjectId: s.subjects[0] }, 1), entry = entries.find((e) => e.questionId === q)!
    const admin = as(s.admin, 'ADMIN', NOW), closing = { questionId: q, reportIds: entry.reports.map((r) => r.id), closed: true }
    expect((await Promise.all([setReportsClosed(admin, closing), setReportsClosed(admin, closing)])).map(errorOf)).toEqual(['saved', 'saved'])
    expect(await db.auditLog.count({ where: { action: 'question_reports_closed', details: { path: ['questionId'], equals: q } } })).toBe(1)
    expect((await reportPage(db, { closed: true, subjectId: s.subjects[0] }, 1)).entries[0].reports[0].closedBy).toMatch(/^ADMIN/)
    expect(errorOf(await setReportsClosed(me, closing))).toBe('auth.actionForbidden')
  })

  it('the database refuses what the code must never do', async () => {
    const s = await banks(1, 5), id = await made(s.studentId, s.subjects[0]); ok(await save(s.studentId, id, [[1, 1]], true))
    const open = await made(s.studentId, s.subjects[0])
    const p = { studentId: s.studentId, subjectId: s.subjects[0], day: toColumn('2026-11-01'), questionCount: 5, createdAt: NOW }
    for (const [name, work] of Object.entries<() => Promise<unknown>>({
      delete: () => db.$executeRaw`DELETE FROM practice_exams WHERE id = ${id}::uuid`,
      'answer after the end': () => db.$executeRaw`UPDATE practice_questions SET option_key = 2 WHERE practice_exam_id = ${id}::uuid`,
      'another score': () => db.$executeRaw`UPDATE practice_exams SET correct = 5 WHERE id = ${id}::uuid`,
      'another question': () => db.$executeRaw`UPDATE practice_questions SET version = 2 WHERE practice_exam_id = ${open}::uuid`,
      'submitted after 24 hours': () => db.$executeRaw`UPDATE practice_exams SET submitted_at = ${later(24)}, correct = 0 WHERE id = ${open}::uuid`,
      'second unfinished': () => db.practiceExam.create({ data: { ...p, id: randomUUID(), dayNumber: 3 } }),
      'same number of the day': () => db.practiceExam.create({ data: { ...p, id: randomUUID(), dayNumber: 1, submittedAt: NOW, correct: 0 } }),
    })) expect([name, await work().then(() => 'saved', () => 'refused')]).toEqual([name, 'refused'])
  })
})
