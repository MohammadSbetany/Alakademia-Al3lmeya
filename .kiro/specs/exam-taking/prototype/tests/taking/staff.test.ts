import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { attemptList, introAnswerList, staffAttempt } from '@/lib/db/queries/exam-results'
import { saveIntro } from '@/lib/exams/intro'
import { withdrawMakeup } from '@/lib/exams/makeups'
import { removeQuestion } from '@/lib/exams/operations'
import { mayAsk } from '@/lib/exams/request-limit'
import { ok, published, school, T, user } from '../exams/world'
import { admin, begin, makeup, page, start, student, yes } from './help'

const at = (time: string) => T(`11-10T${time}`)

it('lists and attempts for admin and teacher (Requirement 12, 18.8)', async () => {
  const s = await school(5); await published(s); const [none, runs, sent, time, again] = s.students
  const [intro] = ok(await saveIntro(admin(s, T('11-02T08:00')), { examId: s.midterm, seen: [], questions: [{ id: null, type: 'OPEN', text: 'x', boxes: [], required: false }] })).ids
  const go = async (id: string, now: Date, text = '') => { const { attemptId } = ok(await start(student(id, now), s.midterm, [{ id: intro, text, boxes: [] }])); return { attemptId, page: await page(student(id, now), attemptId) } }
  const x = await go(sent, at('09:00'), 'جوابي'), q = x.page.questions
  await go(time, at('09:00')); const first = await go(again, at('09:00')); await go(runs, at('10:30'))
  await x.page.save(student(sent, at('09:10')), q.map((y) => x.page.choice(y.id, 1)), true)
  await makeup(s, at('10:05'), again, '11-10T10:10', '11-10T12:00'); const second = await go(again, at('10:10'))
  const list = (f: object = {}, teacherId: string | null = null) => attemptList(db, s.midterm, { page: 1, teacherId, ...f }, at('10:40'))
  const all = await list()
  expect(all.totals).toEqual({ NOT_YET: 1, MISSED: 0, RUNNING: 2, SUBMITTED: 1, TIME: 1 })
  expect([all.found, all.rows.find((r) => r.studentId === again)!.attemptId, all.rows.find((r) => r.studentId === sent)!.answers]).toEqual([5, second.attemptId, 3])
  expect((await list({ state: 'SUBMITTED' })).rows.map((r) => r.studentId)).toEqual([sent])
  expect((await list({ search: '%' })).found).toBe(0)
  const other = await user('TEACHER')
  expect([(await list({}, s.teacher)).found, (await list({}, other)).found]).toEqual([5, 0])
  await yes((confirmed) => removeQuestion(admin(s, at('10:41')), { examId: s.midterm, examQuestionId: q[1].id, take: true, confirmed }))
  const now = at('10:42')
  const mine = (await staffAttempt(db, x.attemptId, null, now))!, theirs = (await staffAttempt(db, x.attemptId, s.teacher, now))!
  expect([mine.counts, mine.released, mine.result!.questions.map((y) => y.removed), theirs.result!.questions.length]).toEqual([true, false, [false, false, true], 2])
  expect((await staffAttempt(db, second.attemptId, s.teacher, now))!.result).toBeNull() // Still running
  expect(await staffAttempt(db, x.attemptId, other, now)).toBeNull()
  expect([await staffAttempt(db, first.attemptId, s.teacher, now), (await staffAttempt(db, first.attemptId, null, now))!.counts]).toEqual([null, false])
  const m = await db.examMakeup.findFirstOrThrow({ where: { studentId: again } })
  await yes((confirmed) => withdrawMakeup(admin(s, at('10:50')), { makeupId: m.id, confirmed }))
  expect((await staffAttempt(db, first.attemptId, s.teacher, at('10:51')))!.counts).toBe(true)
  const answers = await introAnswerList(db, intro, s.classId, 1)
  expect([answers.total, answers.rows[0].text]).toEqual([1, 'جوابي'])
  expect(Array.from({ length: 121 }, () => mayAsk(none, 60_000)).filter((y) => !y)).toHaveLength(1)
  expect(mayAsk(none, 120_000)).toBe(true)
})
