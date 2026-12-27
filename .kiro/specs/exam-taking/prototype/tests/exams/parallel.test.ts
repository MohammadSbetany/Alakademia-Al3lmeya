import { appendFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { beforeAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { hebronDay } from '@/lib/academics/calendar'
import { runChange } from '@/lib/academics/change'
import { shareExam } from '@/lib/exams/access'
import { createQuestion, editQuestion, setHidden } from '@/lib/question-bank/operations'
import { addNewQuestion, addQuestions, cancelExam, copyQuestions, correctQuestion, moveQuestion, publishExam, refreshQuestion, removeQuestion, restoreExam, setPoints, unpublishExam, updateExam } from '@/lib/exams/operations'
import { giveMakeups, rejectRequest, requestMakeup, withdrawMakeup } from '@/lib/exams/makeups'
import { saveIntro } from '@/lib/exams/intro'
import { pickForPractice, shareBank } from '@/lib/db/queries/practice-questions'
import { as, content, enroll, ok, published, question, result, running, school, settings, startExam, T } from './world'

const say = (x: string) => { appendFileSync('measurements.txt', `${x}\n`); console.log(x) }
const DURING = T('11-10T10:00')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

it('a start does not wait for another start that is not finished', async () => {
  const s = await school(2); await published(s)
  let release = () => {}
  const held = runChange(as(s.students[0], 'STUDENT', DURING), async (c) => {
    await shareExam(c, s.midterm); await new Promise<void>((r) => { release = r }); return { success: true, data: null }
  }, null)
  await wait(100)
  const a = performance.now()
  ok(await startExam(as(s.students[1], 'STUDENT', DURING), s.midterm))
  const waited = performance.now() - a
  release(); ok(await held)
  say(`\n--- parallel\nstart beside an unfinished start: ${waited.toFixed(0)} ms`)
  expect(waited).toBeLessThan(80)
})

it('500 starts at once, and a correction in between', async () => {
  const s = await school(0); const q = await published(s, 50)
  const students: string[] = []
  for (let i = 0; i < 500; i += 25) students.push(...await Promise.all(Array.from({ length: 25 }, () => enroll(s.admin, s.classId, s.offeringId))))
  const clock = running(DURING), [row] = await db.examQuestion.findMany({ where: { examId: s.midterm }, orderBy: { position: 'asc' } })
  const c = content(), times: number[] = []
  const a = performance.now()
  const correction = (async () => {
    await wait(30)
    const input = { examId: s.midterm, examQuestionId: row.id, seenVersion: 1, content: c, alsoInBank: true, addAnyway: true }
    const b = performance.now()
    const first: any = await correctQuestion(as(s.admin, 'ADMIN', clock), { ...input, confirmed: [] })
    ok(await correctQuestion(as(s.admin, 'ADMIN', clock), { ...input, confirmed: first.warnings.map((g: any) => g.fingerprint) }))
    return performance.now() - b
  })()
  const starts = await Promise.all(students.map(async (id, i) => { await wait(i < 300 ? 0 : i); const b = performance.now(); const r = ok(await startExam(as(id, 'STUDENT', clock), s.midterm)); times.push(performance.now() - b); return r.seen }))
  const all = performance.now() - a
  say(`500 starts at once: ${all.toFixed(0)} ms for all, slowest ${Math.max(...times).toFixed(0)} ms, the correction (2 requests) ${(await correction).toFixed(0)} ms`)
  const old = await db.questionVersion.findFirstOrThrow({ where: { questionId: q[0], number: 1 } })
  for (const x of new Set(starts)) expect([old.text, c.text]).toContain(x.split('|')[0])
  expect(all).toBeLessThan(5000)
})

it('everything at once: no deadlock, no broken exam', async () => {
  const s = await school(6), students = s.students
  const exams = [s.midterm, (await db.exam.findFirstOrThrow({ where: { offeringId: s.offeringId, type: 'FINAL' } })).id]
  const bank = [...await published(s, 8), ...await published(s, 8, exams[1])]
  const clock = running(DURING), admin = as(s.admin, 'ADMIN', clock), teacher = as(s.teacher, 'TEACHER', clock)
  const any = <X>(a: X[]) => a[Math.floor(Math.random() * a.length)]
  const deadlocks = async () => Number((await db.$queryRaw<{ n: bigint }[]>`SELECT deadlocks AS n FROM pg_stat_database WHERE datname = current_database()`)[0].n)
  const before = await deadlocks()
  /** Like a person: sees the warnings and confirms them */
  const sure = async (run: (confirmed: string[]) => Promise<any>) => { const r = await run([]); return r.warnings && !r.adminOnly ? run(r.warnings.map((g: any) => g.fingerprint)) : r }
  const row = async (e: string) => any(await db.examQuestion.findMany({ where: { examId: e } }))
  const staff: (() => Promise<any>)[] = [
    () => createQuestion(teacher, { id: randomUUID(), subjectId: s.subjectId, content: content(`سؤال ${any(['أ', 'ب', 'ج'])}`), addAnyway: false }),
    async () => { const id = any(bank), q = await db.question.findUniqueOrThrow({ where: { id } }); return editQuestion(admin, { id, seenVersion: q.version, content: content(), addAnyway: true }) },
    () => setHidden(admin, { id: any(bank), hidden: Math.random() < 0.3 }),
    () => { const e = any(exams); return sure((confirmed) => addQuestions(admin, { examId: e, questionIds: [any(bank), any(bank)], confirmed })) },
    () => sure((confirmed) => copyQuestions(admin, { examId: exams[0], fromExamId: exams[1], confirmed })), () => sure((confirmed) => copyQuestions(admin, { examId: exams[1], fromExamId: exams[0], confirmed })),
    () => { const e = any(exams), id = randomUUID(), c = content(); return sure((confirmed) => addNewQuestion(admin, { examId: e, id, content: c, addAnyway: true, confirmed })) },
    async () => { const e = any(exams), r = await row(e); return sure((confirmed) => removeQuestion(admin, { examId: e, examQuestionId: r.id, take: r.state === 'IN', confirmed })) },
    async () => { const e = any(exams), a = await row(e), b = await row(e); return sure((confirmed) => moveQuestion(admin, { examId: e, examQuestionId: a.id, neighbourId: b.id, confirmed })) },
    async () => { const e = any(exams), r = await row(e); return sure((confirmed) => setPoints(admin, { examId: e, seen: { [r.id]: String(r.points) }, points: any(['1', '2', '3']), confirmed })) },
    async () => { const e = any(exams), r = await row(e); return refreshQuestion(teacher, { examId: e, examQuestionId: r.id, seenVersion: r.version }) },
    async () => { const e = any(exams), r = await row(e), c = content(); return sure((confirmed) => correctQuestion(admin, { examId: e, examQuestionId: r.id, seenVersion: r.version, content: c, alsoInBank: Math.random() < 0.5, addAnyway: true, confirmed })) },
    async () => { const e = any(exams), seen = await settings(e); return sure((confirmed) => updateExam(admin, { examId: e, seen, wanted: { ...seen, durationMinutes: any([40, 50, 60]) }, confirmed })) },
    () => publishExam(admin, { examId: exams[1] }), () => unpublishExam(teacher, { examId: exams[1] }),
    async () => { const r = await sure((confirmed) => cancelExam(admin, { examId: exams[1], confirmed })); await restoreExam(admin, { examId: exams[1] }); return r },
    () => { const e = any(exams), who = [any(students), any(students)]; return sure((confirmed) => giveMakeups(admin, { examId: e, studentIds: [...new Set(who)], startsAt: T('11-12T09:00'), endsAt: T('11-12T12:00'), confirmed })) },
    async () => { const m = await db.examMakeup.findFirst({ where: { withdrawnAt: null } }); return m ? withdrawMakeup(admin, { makeupId: m.id, confirmed: [] }) : { success: true } },
    async () => { const r = await db.makeupRequest.findFirst({ where: { decision: null } }); return r ? rejectRequest(admin, { requestId: r.id, note: '' }) : { success: true } },
    async () => { const e = any(exams), rows = await db.examIntroQuestion.findMany({ where: { examId: e, retiredAt: null }, orderBy: { position: 'asc' } }); return saveIntro(admin, { examId: e, seen: rows.map((r) => r.id), questions: [{ id: null, type: 'OPEN', text: 'x', boxes: [], required: false }] }) },
  ]
  const student: (() => Promise<any>)[] = [
    () => startExam(as(any(students), 'STUDENT', clock), any(exams)),
    () => requestMakeup(as(any(students), 'STUDENT', clock), { examId: any(exams), reason: 'x' }),
    () => runChange(as(any(students), 'STUDENT', clock), async (c) => { await shareBank(c.tx, s.subjectId); await pickForPractice(c.tx, s.subjectId, c.actorId!, 5, c.now, hebronDay(c.now)); return { success: true, data: null } }, null),
  ]
  const results = new Map<string, number>(), a = performance.now()
  await Promise.all(Array.from({ length: 30 }, async (_, w) => { for (let i = 0; i < 40; i++) {
    const r = await any(w < 15 ? staff : student)(); const name = result(r)
    results.set(name, (results.get(name) ?? 0) + 1)
  } }))
  await wait(1200) // PostgreSQL writes its statistics late
  const found = (await deadlocks()) - before
  say(`1,200 mixed changes from 30 people: ${(performance.now() - a - 1200).toFixed(0)} ms, deadlocks ${found}, results ${JSON.stringify(Object.fromEntries([...results].sort((x, y) => y[1] - x[1]).slice(0, 12)))}`)
  expect(found).toBe(0)
  expect(results.get('auth.busy') ?? 0).toBe(0)
  // What must always be true
  const broken = await db.$queryRaw<unknown[]>`
    SELECT q.id FROM questions q JOIN question_versions v ON v.question_id = q.id AND v.number = q.version WHERE v.exact_key <> q.exact_key OR v.similar_key <> q.similar_key
    UNION ALL SELECT v.question_id FROM question_versions v LEFT JOIN answer_keys k ON k.question_id = v.question_id AND k.number = v.number WHERE k.number IS NULL
    UNION ALL SELECT e.id FROM exams e WHERE e.published_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM exam_questions x WHERE x.exam_id = e.id AND x.state = 'IN')`
  expect(broken).toEqual([])
}, 120_000)
