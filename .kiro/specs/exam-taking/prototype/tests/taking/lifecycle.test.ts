import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { toColumn } from '@/lib/academics/calendar'
import { examResults, studentResult } from '@/lib/db/queries/exam-results'
import { openExams, ownExam } from '@/lib/db/queries/own-exams'
import { openAttempt } from '@/lib/exams/attempts'
import { saveIntro } from '@/lib/exams/intro'
import { withdrawMakeup } from '@/lib/exams/makeups'
import { addNewQuestion, cancelExam, correctQuestion, removeQuestion, restoreExam, setPoints } from '@/lib/exams/operations'
import { as, content, enroll, ok, published, result, school, T, uuid } from '../exams/world'
import { admin, answersOf, attempt, begin, change, correctKey, makeup, page, running, start, student, yes } from './help'

const at = (time: string) => T(`11-10T${time}`)
const resultOf = async (examId: string, id: string, now: Date) => {
  const [r] = await examResults(db, [examId], [id], now)
  return r.kind === 'RESULT' ? `${r.points} of ${r.total}` : r.kind
}

describe('starting', () => {
  it('only in the own period, and only once', async () => {
    const s = await school(3); await published(s)
    const [a, b] = s.students
    expect(await start(student(a, at('08:59')), s.midterm)).toMatchObject({ error: 'examTaking.notStarted', params: { time: expect.stringContaining('11:00') } })
    // The request arrived before the start and waited for a lock until after it: 2.1 looks at the arrival
    expect(result(await start(student(a, at('09:01')), s.midterm, [], at('08:59')))).toBe('examTaking.notStarted')
    const first = ok(await start(student(a, at('09:00')), s.midterm))
    expect(ok(await start(student(a, at('09:10')), s.midterm))).toEqual(first)
    expect((await attempt(first.attemptId)).startedAt).toEqual(at('09:00'))
    expect(result(await start(student(a, at('10:00')), s.midterm))).toBe('examTaking.alreadySent') // Its time is over
    expect(result(await start(student(b, at('12:00')), s.midterm))).toBe('examTaking.over')
    const other = await school(1); await published(other)
    expect(result(await start(student(a, at('09:30')), other.midterm))).toBe('auth.forbidden')
    expect(result(await start(student(a, at('09:30')), randomUUID()))).toBe('auth.forbidden')
    expect(result(await start(as(s.teacher, 'TEACHER', at('09:30')), s.midterm))).toBe('auth.actionForbidden')
    // Rows of audit: only IDs
    const log = await db.auditLog.findMany({ where: { action: 'exam_attempt_started', userId: a } })
    expect(log.map((l) => l.details)).toEqual([{ attemptId: first.attemptId, examId: s.midterm, offeringId: s.offeringId }])
    expect(log[0].ipAddress).toBe('10.0.0.1')
  })

  it('states of 1.4 and the check of 10.8', async () => {
    const s = await school(2); await published(s); const [a, b] = s.students
    const see = async (id: string, now: Date) => (await ownExam(db, id, s.midterm, now))?.state
    const open = async (id: string, now: Date) => (await openExams(db, id, now, s.subjectId)).map((o) => o.endsAt.toISOString().slice(5, 16))
    expect([await see(a, at('08:00')), await see(a, at('09:00')), await see(a, at('12:00'))]).toEqual(['NOT_YET', 'OPEN', 'MISSED'])
    expect([await open(a, at('08:00')), await open(a, at('12:00'))]).toEqual([[], []])
    const x = await begin(a, s.midterm, at('09:00'))
    expect([await see(a, at('09:59')), await see(a, at('10:00'))]).toEqual(['RUNNING', 'ENDED'])
    expect(await open(a, at('11:59'))).toEqual(['11-10T12:00']) // Also after the end of the attempt
    await x.page.save(student(a, at('09:10')), [], true)
    expect([await see(a, at('09:11')), await see(a, T('11-11T12:00')), await see(b, T('11-11T12:00'))]).toEqual(['ENDED', 'VISIBLE', 'VISIBLE'])
    // A makeup exam after the release: only it counts as open
    await makeup(s, T('11-12T08:00'), a, '11-13T09:00', '11-13T12:00')
    expect([await see(a, T('11-12T09:00')), await see(a, T('11-13T10:00')), await see(b, T('11-13T10:00'))]).toEqual(['NOT_YET', 'OPEN', 'VISIBLE'])
    expect([await open(a, T('11-13T10:00')), await open(b, T('11-13T10:00'))]).toEqual([['11-13T12:00'], []])
  })

  it('own exams: left, joined, added by mistake (1.2, 1.3, 8.8, 8.9)', async () => {
    const s = await school(4); await published(s); const [left, late, wrong, stays] = s.students
    const see = async (id: string, now = at('09:30')) => (await ownExam(db, id, s.midterm, now))?.state ?? 'none'
    const end = (id: string, day: string, endKind = 'LEFT') => db.$executeRaw`UPDATE enrollments SET ended_on = ${toColumn(day)}, end_kind = ${endKind}::"EndKind", end_action_id = start_action_id WHERE student_id = ${id}::uuid`
    const x = await begin(stays, s.midterm, at('09:00')), y = await begin(wrong, s.midterm, at('09:00'))
    await end(left, '2026-11-09'); expect(await see(left)).toBe('none')
    await end(left, '2026-11-10'); expect(await see(left)).toBe('MISSED') // Own, but no new start
    expect(result(await start(student(left, at('09:30')), s.midterm))).toBe('examTaking.over')
    await end(stays, '2026-11-09'); expect(await see(stays)).toBe('RUNNING') // Goes on
    expect((await x.page.save(student(stays, at('09:30')), [x.page.choice(x.page.questions[0].id, 1)])).state).toBe('RUNNING')
    await db.$executeRaw`UPDATE enrollments SET started_on = '2026-11-11' WHERE student_id = ${late}::uuid`
    expect(await see(late)).toBe('none')
    const m = await db.classMembership.findFirstOrThrow({ where: { studentId: wrong } })
    await db.$executeRaw`UPDATE class_memberships SET mistake_action_id = start_action_id, ended_on = '2026-11-10', end_kind = 'REMOVED', end_action_id = start_action_id WHERE id = ${m.id}::uuid`
    expect(await see(wrong)).toBe('none')
    expect(result(await y.page.send(student(wrong, at('09:30')), []))).toBe('auth.forbidden')
    expect(result(await openAttempt(student(wrong, at('09:30')), { attemptId: y.attemptId, arrivedAt: at('09:30'), loginAt: null }))).toBe('auth.forbidden')
    // Another student gets the same answer as for an ID that does not exist
    expect(result(await x.page.send(student(left, at('09:30')), []))).toBe('auth.forbidden')
  })
})

describe('time', () => {
  it('the second of the deadline, by the arrival at the server', async () => {
    const s = await school(1); await published(s); const [a] = s.students
    const x = await begin(a, s.midterm, at('11:30')), q = x.page.questions
    expect((await attempt(x.attemptId)).endsAt).toEqual(at('12:00')) // Example 9 of 10.9
    const end = at('12:00').getTime(), ms = (n: number) => new Date(end + n)
    expect(await x.page.save(student(a, ms(-1)), [x.page.choice(q[0].id, 2)])).toMatchObject({ state: 'RUNNING', left: 1 })
    // Arrived one millisecond before the end, and waited 3 seconds for the database
    expect((await x.page.save(student(a, ms(3000)), [x.page.choice(q[1].id, 3)], false, ms(-1))).state).toBe('RUNNING')
    expect(await x.page.save(student(a, ms(0)), [x.page.choice(q[0].id, 4), x.page.choice(q[2].id, 1)])).toEqual({ state: 'ENDED', by: 'TIME', at: at('12:00').toISOString(), lost: 2 })
    expect(await x.page.save(student(a, ms(5)), [x.page.choice(q[2].id, 1)], true)).toMatchObject({ state: 'ENDED', by: 'TIME', lost: 1 })
    expect(await answersOf(x.attemptId)).toEqual({ [q[0].id]: 2, [q[1].id]: 3 })
    expect((await attempt(x.attemptId)).endKind).toBeNull()
    expect(await resultOf(s.midterm, a, ms(0))).toMatch(/ of 3$/)
  })

  it('longer, shorter, and never again after the end (3.7, 3.8)', async () => {
    const s = await school(3); await published(s); const [a, b, c] = s.students
    const x = await begin(a, s.midterm, at('09:00')), done = await begin(b, s.midterm, at('09:00'))
    await done.page.save(student(b, at('09:20')), [], true)
    await change(s, at('09:30'), { durationMinutes: 90 })
    expect((await x.page.save(student(a, at('09:31')), [])) as any).toMatchObject({ endsAt: at('10:30').toISOString() })
    expect((await attempt(done.attemptId)).endsAt).toEqual(at('09:20'))
    const y = await begin(c, s.midterm, at('09:35'))
    await x.page.save(student(a, at('09:39')), [x.page.choice(x.page.questions[0].id, 1)])
    await change(s, at('09:40'), { durationMinutes: 30 }) // Over for the first, not for the other
    expect(await x.page.save(student(a, at('09:41')), [x.page.choice(x.page.questions[1].id, 1)])).toMatchObject({ state: 'ENDED', by: 'TIME', at: at('09:40').toISOString(), lost: 1 })
    expect((await attempt(y.attemptId)).endsAt).toEqual(at('10:05'))
    await change(s, at('09:45'), { durationMinutes: 120, endsAt: at('15:00') })
    expect((await attempt(x.attemptId)).endsAt).toEqual(at('09:40'))
    expect((await attempt(y.attemptId)).endsAt).toEqual(at('11:35'))
    expect(result(await start(student(a, at('09:50')), s.midterm))).toBe('examTaking.alreadySent')
    // Arrived before the change, processed after it: still counts
    await change(s, at('10:00'), { durationMinutes: 10 })
    expect((await y.page.save(student(c, at('10:01')), [y.page.choice(y.page.questions[0].id, 1)], false, new Date(at('10:00').getTime() - 5))).state).toBe('RUNNING')
  })

  it('cancelled, restored, and the time went on (8.7)', async () => {
    const s = await school(1); await published(s); const [a] = s.students
    const x = await begin(a, s.midterm, at('09:00')), q = x.page.questions[0].id
    await yes((confirmed) => cancelExam(admin(s, at('09:10')), { examId: s.midterm, confirmed }))
    expect(await x.page.save(student(a, at('09:11')), [x.page.choice(q, 1)])).toEqual({ state: 'CANCELLED' })
    expect(await x.page.save(student(a, at('09:11')), [], true)).toEqual({ state: 'CANCELLED' })
    expect(await ownExam(db, a, s.midterm, at('09:11'))).toBeNull()
    ok(await restoreExam(admin(s, at('09:30')), { examId: s.midterm }))
    expect((await x.page.save(student(a, at('09:31')), [x.page.choice(q, 2)])) as any).toMatchObject({ state: 'RUNNING', endsAt: at('10:00').toISOString() })
    expect(await answersOf(x.attemptId)).toEqual({ [q]: 2 })
  })
})

describe('answers', () => {
  it('order, repetition, several pages, foreign questions', async () => {
    const s = await school(1); await published(s); const [a] = s.students
    const { attemptId, page: one } = await begin(a, s.midterm, at('09:00')), now = student(a, at('09:05')), q = one.questions.map((x) => x.id)
    const older = one.choice(q[0], 1), newer = one.choice(q[0], 2)
    expect(await one.save(now, [newer])).not.toHaveProperty('newer')
    expect(await one.save(now, [older])).toMatchObject({ newer: [newer] }) // Arrives late (5.4)
    const saved = await db.examAnswer.findFirstOrThrow({ where: { attemptId } })
    expect(await one.save(student(a, at('09:06')), [newer])).not.toHaveProperty('newer')
    expect(await db.examAnswer.findFirstOrThrow({ where: { attemptId } })).toEqual(saved) // Nothing changed (5.5)

    const offline = [one.choice(q[0], 3), one.choice(q[1], 3)] // Chosen without a connection
    const two = await page(now, attemptId)
    expect(two.answers).toEqual([newer])
    expect(await one.save(now, offline)).toEqual({ state: 'OTHER_PAGE' })
    expect(await one.save(now, [], true)).toEqual({ state: 'OTHER_PAGE' })
    await two.save(now, [two.choice(q[1], 4)])
    const three = await page(now, attemptId) // "المتابعة هنا" on the first device, with its choices
    expect(await three.save(now, offline)).toMatchObject({ newer: [[q[1], 4, 2, 1]] }) // 6.6
    expect(await answersOf(attemptId)).toEqual({ [q[0]]: 3, [q[1]]: 4 })

    const other = await school(1); await published(other)
    const foreign = await db.examQuestion.findFirstOrThrow({ where: { examId: other.midterm } })
    expect(result(await three.send(now, [three.choice(q[2], 1), three.choice(foreign.id, 1)]))).toBe('auth.actionForbidden')
    expect(result(await three.send(now, [[q[2], 1, 99, 1]]))).toBe('auth.actionForbidden') // A page that does not exist yet
    expect(Object.keys(await answersOf(attemptId))).toHaveLength(2)
  })

  it('a submission saves the last choices and ends everything', async () => {
    const s = await school(1); await published(s); const [a] = s.students
    const { attemptId, page: p } = await begin(a, s.midterm, at('09:00')), q = p.questions.map((x) => x.id)
    const last = p.choice(q[0], 2)
    const confirmed = await p.save(student(a, at('09:05')), [last], true)
    expect(confirmed).toEqual({ state: 'ENDED', by: 'SUBMITTED', at: at('09:05').toISOString(), lost: 0 })
    expect(await p.save(student(a, at('09:06')), [last], true)).toEqual(confirmed) // Sent twice (7.5)
    // Arrived before the submission, but was slower
    expect(await p.save(student(a, at('09:06')), [p.choice(q[1], 1)], false, at('09:04'))).toMatchObject({ state: 'ENDED', by: 'SUBMITTED', lost: 1 })
    expect(await answersOf(attemptId)).toEqual({ [q[0]]: 2 })
    expect(await db.auditLog.count({ where: { action: 'exam_attempt_submitted', userId: a } })).toBe(1)
  })

  it('the database refuses what the code never does (16.4)', async () => {
    const s = await school(1); await published(s); const [a] = s.students
    const { attemptId, page: p } = await begin(a, s.midterm, at('09:00')), q = p.questions.map((x) => x.id)
    await p.save(student(a, at('09:05')), [p.choice(q[0], 2)], true)
    const no = async (run: () => Promise<unknown>) => expect(await run().then(() => 'done', () => 'refused')).toBe('refused')
    await no(() => db.examAnswer.updateMany({ where: { attemptId }, data: { optionKey: 3 } }))
    await no(() => db.examAnswer.deleteMany({ where: { attemptId } })); await no(() => db.examAttempt.deleteMany({ where: { id: attemptId } }))
    await no(() => db.examAnswer.create({ data: { attemptId, examId: s.midterm, questionId: q[1], optionKey: 1, page: 1, place: 9, savedAt: at('09:04') } }))
    await no(() => db.examAttempt.update({ where: { id: attemptId }, data: { endsAt: at('11:00'), endsSetAt: at('09:06'), endKind: null } }))
    await no(() => db.examAttempt.update({ where: { id: attemptId }, data: { startedAt: at('09:01') } }))
    const b = await enroll(s.admin, s.classId, s.offeringId), y = await begin(b, s.midterm, at('09:00'))
    await no(() => db.examAttempt.update({ where: { id: y.attemptId }, data: { endsAt: at('11:30'), endsSetAt: at('10:00') } })) // Its time is over
    await no(() => db.examAnswer.create({ data: { attemptId: y.attemptId, examId: s.midterm, questionId: q[1], optionKey: 1, page: 1, place: 1, savedAt: at('10:00') } }))
    await db.examAnswer.create({ data: { attemptId: y.attemptId, examId: s.midterm, questionId: q[1], optionKey: 1, page: 1, place: 1, savedAt: at('09:59') } })
  })
})

describe('changes during an attempt (8.1 to 8.5), and the examples of 10.9', () => {
  it('examples 1 to 6, and what the page sees', async () => {
    const s = await school(3); await published(s); const [a, b, none] = s.students
    const rows = await db.examQuestion.findMany({ where: { examId: s.midterm }, orderBy: { position: 'asc' } })
    for (const [i, points] of ['1', '2', '2.5'].entries()) {
      ok(await setPoints(admin(s, T('11-01T09:00')), { examId: s.midterm, seen: { [rows[i].id]: '1' }, points, confirmed: [] }))
    }
    const x = await begin(a, s.midterm, at('09:00')), y = await begin(b, s.midterm, at('09:00'))
    const now = student(a, at('09:05')), [k1, k2, k3] = await Promise.all(rows.map((r) => correctKey(r.id))), wrong = k2 % 4 + 1
    await x.page.save(now, [x.page.choice(rows[0].id, k1), x.page.choice(rows[1].id, wrong), x.page.choice(rows[2].id, k3)])
    expect(await resultOf(s.midterm, a, at('09:06'))).toBe('RUNNING')
    const later = at('10:00')
    expect([await resultOf(s.midterm, a, later), await resultOf(s.midterm, b, later), await resultOf(s.midterm, none, later)]).toEqual(['3.5 of 5.5', '0 of 5.5', 'NO_SUBMISSION'])

    // Example 2: removed. The page gets the other questions and the message
    const tag = running(await x.page.save(now, [])).tag
    await yes((confirmed) => removeQuestion(admin(s, at('09:10')), { examId: s.midterm, examQuestionId: rows[1].id, take: true, confirmed }))
    const without = running(await x.page.save(student(a, at('09:11')), [x.page.choice(rows[1].id, k2), x.page.choice(rows[0].id, k1)])) // 5.6
    expect(without.questions!.map((q) => q.id)).toEqual([rows[0].id, rows[2].id])
    expect((await answersOf(x.attemptId))[rows[1].id]).toBe(wrong)
    expect(await resultOf(s.midterm, a, later)).toBe('3.5 of 3.5')
    await yes((confirmed) => removeQuestion(admin(s, at('09:12')), { examId: s.midterm, examQuestionId: rows[1].id, take: false, confirmed }))
    const back = running(await x.page.save(student(a, at('09:13')), []))
    expect([back.tag, back.questions, x.page.questions.map((q) => q.id)]).toEqual([tag, undefined, rows.map((r) => r.id)])

    // Example 3: only the correct answer changes. No sign of it (8.5)
    const text = (await db.questionVersion.findFirstOrThrow({ where: { questionId: rows[1].questionId } }))
    const place = text.optionKeys.indexOf(wrong)
    const same = { text: text.text, options: text.options as [string, string, string, string], correct: place, difficulty: 'EASY' as const }
    const fix = (c: typeof same, seenVersion: number, time: string) => yes((confirmed) => correctQuestion(admin(s, at(time)), { examId: s.midterm, examQuestionId: rows[1].id, seenVersion, content: c, alsoInBank: true, addAnyway: true, confirmed }) as any)
    const before = JSON.stringify(await x.page.save(student(a, at('09:20')), []))
    const corrected = [place, place + 1].map((correct) => ({ ...same, correct }))
    await fix(corrected.find((c) => c.correct >= 0 && c.correct <= 4)!, 1, '09:15')
    expect(await correctKey(rows[1].id)).not.toBe(k2)
    expect(JSON.stringify(await x.page.save(student(a, at('09:20')), []))).toBe(before)
    if (await correctKey(rows[1].id) !== wrong) throw new Error('the test chose the wrong place')
    expect(await resultOf(s.midterm, a, later)).toBe('5.5 of 5.5')

    // A text: the page gets it, with the mark (8.2)
    await fix({ ...corrected[0], text: 'نص مصحح' }, 2, '09:21')
    const seen = running(await x.page.save(student(a, at('09:22')), [])).questions!
    expect(seen.map((q) => [q.corrected, q.added])).toEqual([[false, false], [true, false], [false, false]])
    expect(seen[1].text).toBe('نص مصحح')

    // Example 4: added after b submitted
    await y.page.save(student(b, at('09:25')), [], true)
    await yes((confirmed) => addNewQuestion(admin(s, at('09:30')), { examId: s.midterm, id: uuid(), content: content(), addAnyway: true, confirmed }) as any)
    expect(running(await x.page.save(student(a, at('09:31')), [])).questions!.map((q) => q.added)).toEqual([false, false, false, true])
    expect([await resultOf(s.midterm, a, later), await resultOf(s.midterm, b, later)]).toEqual(['5.5 of 6.5', '0 of 6.5'])
  })

  it('makeup exams: examples 7 and 8, the earlier attempt, withdrawal (9.1 to 9.7)', async () => {
    const s = await school(1); await published(s); const [a] = s.students
    const rows = await db.examQuestion.findMany({ where: { examId: s.midterm }, orderBy: { position: 'asc' } })
    const keys = await Promise.all(rows.map((r) => correctKey(r.id)))
    const x = await begin(a, s.midterm, at('09:00'))
    await x.page.save(student(a, at('09:05')), [0, 1].map((i) => x.page.choice(rows[i].id, keys[i])))
    await makeup(s, at('09:10'), a, '11-10T09:20', '11-10T11:00') // While the first attempt runs
    expect((await x.page.save(student(a, at('09:15')), [])).state).toBe('RUNNING')
    expect(result(await start(student(a, at('09:15')), s.midterm))).toBe('examTaking.notStarted')
    const own = (await ownExam(db, a, s.midterm, at('09:20')))!
    expect([own.state, own.canStart]).toEqual(['RUNNING', true])
    // 10.8: the makeup exam and the running attempt are one entry, with the later end
    expect(await openExams(db, a, at('09:15'))).toMatchObject([{ examId: s.midterm, type: 'MIDTERM', name: null, subjectId: s.subjectId, endsAt: at('10:00') }])
    expect((await openExams(db, a, at('09:20')))[0].endsAt).toEqual(at('11:00'))
    const y = await begin(a, s.midterm, at('09:20'))
    expect(await x.page.save(student(a, at('09:21')), [x.page.choice(rows[2].id, 1)])).toMatchObject({ state: 'ENDED', by: 'REPLACED', lost: 1 })
    const [log] = await db.auditLog.findMany({ where: { action: 'exam_attempt_started', userId: a }, orderBy: { createdAt: 'desc' } })
    expect(Object.keys(log.details as object).sort()).toEqual(['attemptId', 'endedAttemptId', 'examId', 'makeupId', 'offeringId'])
    await y.page.save(student(a, at('09:30')), [y.page.choice(rows[0].id, keys[0])], true)
    expect(await resultOf(s.midterm, a, at('10:30'))).toBe('1 of 3')
    // Submitted, but the period of the makeup exam goes on: nothing to see (11.4)
    expect((await examResults(db, [s.midterm], [a], at('10:30')))[0].visible).toBe(false)
    const m = await db.examMakeup.findFirstOrThrow({ where: { studentId: a } })
    await yes((confirmed) => withdrawMakeup(admin(s, at('10:40')), { makeupId: m.id, confirmed }))
    expect((await attempt(y.attemptId)).endKind).toBe('SUBMITTED')
    expect(await resultOf(s.midterm, a, at('10:41'))).toBe('2 of 3')
    // A second one, withdrawn while it runs
    await makeup(s, at('10:50'), a, '11-10T11:00', '11-10T14:00')
    const z = await begin(a, s.midterm, at('11:00')), second = await db.examMakeup.findFirstOrThrow({ where: { studentId: a, withdrawnAt: null } })
    expect((await attempt(z.attemptId)).endsAt).toEqual(at('12:00'))
    await yes((confirmed) => withdrawMakeup(admin(s, at('11:10')), { makeupId: second.id, confirmed }))
    expect(await z.page.save(student(a, at('11:11')), [])).toMatchObject({ state: 'ENDED', by: 'WITHDRAWN', at: at('11:10').toISOString() })
    expect(await resultOf(s.midterm, a, at('11:11'))).toBe('2 of 3')
  })
})

describe('shuffled orders (4.6, 4.7, 8.4, 9.7, 13.4)', () => {
  it('random, fixed for the attempt, and different for each', async () => {
    const s = await school(2); await published(s, 12); const [a, b] = s.students
    await change(s, T('11-02T08:00'), { shuffleQuestions: true, shuffleOptions: true })
    const order = (p: { questions: { id: string; options: { key: number }[] }[] }) => JSON.stringify(p.questions.map((q) => [q.id, q.options.map((o) => o.key)]))
    const x = await begin(a, s.midterm, at('09:00')), y = await begin(b, s.midterm, at('09:00'))
    expect(order(x.page)).not.toBe(order(y.page))
    await change(s, at('09:10'), { shuffleQuestions: false, shuffleOptions: false })
    expect(order(await page(student(a, at('09:11')), x.attemptId))).toBe(order(x.page))
    const [row] = await db.examQuestion.findMany({ where: { id: x.page.questions[5].id } })
    await yes((confirmed) => removeQuestion(admin(s, at('09:12')), { examId: s.midterm, examQuestionId: row.id, take: true, confirmed }))
    await yes((confirmed) => addNewQuestion(admin(s, at('09:13')), { examId: s.midterm, id: uuid(), content: content(), addAnyway: true, confirmed }) as any)
    await yes((confirmed) => removeQuestion(admin(s, at('09:14')), { examId: s.midterm, examQuestionId: row.id, take: false, confirmed }))
    const now = await page(student(a, at('09:15')), x.attemptId)
    expect(order({ questions: now.questions.slice(0, 12) })).toBe(order(x.page))
    expect(now.questions[12].added).toBe(true)
    // The result view has the same order
    const visible = (await studentResult(db, s.midterm, a, T('11-11T12:00')))!
    expect(order(visible)).toBe(order(now))
    expect(await studentResult(db, s.midterm, a, new Date(T('11-11T12:00').getTime() - 1))).toBeNull()
  })
})

describe('questions before the exam (Requirement 18)', () => {
  it('checked on the server, saved with the start, never changed', async () => {
    const s = await school(1); await published(s); const [a] = s.students
    const save = async (now: string, seen: string[], questions: any[]) => ok(await saveIntro(admin(s, T(now)), { examId: s.midterm, seen, questions })).ids
    const [open, boxes, free] = await save('11-02T08:00', [], [
      { id: null, type: 'OPEN', text: 'كيف حالك؟', boxes: [], required: true }, { id: null, type: 'CHECKBOXES', text: 'أقر', boxes: ['نعم', 'قرأت'], required: true },
      { id: null, type: 'OPEN', text: 'ملاحظة', boxes: [], required: false },
    ])
    const go = (intro: any[], id = a) => start(student(id, at('09:00')), s.midterm, intro)
    const none = [{ id: open, text: ' ', boxes: [] }, { id: boxes, text: null, boxes: [] }, { id: free, text: '', boxes: [] }]
    expect(result(await go([]))).toBe('academics.staleData')
    expect(await go(none)).toMatchObject({ error: 'examIntroAnswers.missing', refused: [{ id: open }, { id: boxes }] })
    expect(await go([{ id: open, text: 'م'.repeat(1001), boxes: [] }, { id: boxes, text: null, boxes: [1] }, none[2]])).toMatchObject({ error: 'examIntroAnswers.tooLong', refused: [{ id: open }] })
    expect(result(await go([{ id: open, text: 'بخير', boxes: [] }, { id: boxes, text: null, boxes: [2] }, none[2]]))).toBe('academics.staleData')
    expect(await db.examAttempt.count({ where: { studentId: a } })).toBe(0)
    const good = [{ id: open, text: ' بخير <b>\n', boxes: [] }, { id: boxes, text: null, boxes: [1, 0, 1] }, none[2]]
    const { attemptId } = ok(await go(good))
    expect((await db.examIntroAnswer.findMany({ where: { attemptId }, orderBy: { text: 'asc' } })).map((r) => [r.text, r.boxes])).toEqual([['بخير <b>', []], [null, [0, 1]]])
    await expect(db.examIntroAnswer.updateMany({ where: { attemptId }, data: { text: 'x' } })).rejects.toThrow()
    // Admin edits an answered question: the old row stays (spec 6, 16.7), the unanswered one goes
    await save('11-10T09:30', [open, boxes, free], [{ id: open, type: 'OPEN', text: 'جديد', boxes: [], required: true }])
    expect((await db.examIntroQuestion.findMany({ where: { id: { in: [open, boxes, free] } } })).map((r) => r.id).sort()).toEqual([open, boxes].sort())
    const b = await enroll(s.admin, s.classId, s.offeringId)
    expect(result(await go(good, b))).toBe('academics.staleData') // 18.5
    expect(JSON.stringify(await db.auditLog.findMany())).not.toContain('بخير')
  })
})
