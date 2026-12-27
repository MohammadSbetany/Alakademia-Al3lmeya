import { beforeEach, expect, it } from 'vitest'
import { toColumn } from '@/lib/academics/calendar'
import { getMarks, getReadyExam, getReadyResults, type ExamView } from '@/lib/ready-results/view'
import { db, gradeSchool, makeup, NOW, sit, student, type School } from '../grades/school'
import { klass } from '../world'

let s: School, exam: string, o: string
beforeEach(async () => { s = await gradeSchool(2); o = s.offerings[0]; exam = s.exams[o].midterm })
const view = async (id = exam, now = NOW) => { const v = await getReadyExam(id, undefined, now); if (typeof v === 'string') throw new Error(v); return v }
const inMessage = (v: ExamView, classId = s.classId) => {
  const m = v.classes.find((c) => c.id === classId)?.message
  return m ? m.split('\n').filter((l) => /^\u200F\d+\. /.test(l)).map((l) => l.replace(/^\u200F\d+\. /, '')) : []
}
const names = async (classId = s.classId, id = exam, now = NOW) => inMessage(await view(id, now), classId)
const nameOf = (id: string) => db.user.findUniqueOrThrow({ where: { id } }).then((u) => u.fullName)
let n = 0
const enter = (e: string, value: string | null, examId = exam, savedAt = NOW) => db.enteredGrade.create({ data: { enrollmentId: e, offeringId: o, examId, number: ++n, value, outOf: '40', savedById: s.admin, savedAt } })

it('lists full marks only, and an admin grade in both directions', async () => {
  const [a, b] = s.students
  await sit(a, exam, 2); await sit(b, exam, 1)
  expect(await names()).toEqual([await nameOf(a.id)])
  await enter(a.e[0], '39.99'); expect(await names()).toEqual([])
  await enter(b.e[0], '40'); expect(await names()).toEqual([await nameOf(b.id)])
  await enter(a.e[0], null); expect((await names()).length).toBe(2) // The admin grade was taken back
  await db.exam.update({ where: { id: exam }, data: { percentage: '0' } })
  expect((await names()).length).toBe(2) // 2.4
})
it('compares exactly: 5.5 of 5.5 counts', async () => {
  const [a] = s.students
  const qs = await db.examQuestion.findMany({ where: { examId: exam }, orderBy: { position: 'asc' } })
  await db.examQuestion.update({ where: { id: qs[0].id }, data: { points: '3' } }); await db.examQuestion.update({ where: { id: qs[1].id }, data: { points: '2.5' } })
  await sit(a, exam, 2); expect(await names()).toEqual([await nameOf(a.id)])
  await db.examQuestion.update({ where: { id: qs[1].id }, data: { points: '0.01' } })
  await db.examQuestion.update({ where: { id: qs[0].id }, data: { points: '99.99' } })
  await db.examAnswer.updateMany({ where: { questionId: qs[1].id }, data: { optionKey: 2 } })
  expect(await names()).toEqual([]) // 99.99 of 100
})
it('takes out who ended early, a mistake and a deactivated account, and brings them back', async () => {
  const [a] = s.students, day = toColumn('2027-03-01'), who = [await nameOf(a.id)]
  await sit(a, exam, 2)
  const m = await db.enrollment.findUniqueOrThrow({ where: { id: a.e[0] } })
  await db.enrollment.update({ where: { id: m.id }, data: { endedOn: day, endKind: 'LEFT', endActionId: m.startActionId } }); expect(await names()).toEqual([])
  await db.enrollment.update({ where: { id: m.id }, data: { endedOn: null, endKind: null, endActionId: null } }); expect(await names()).toEqual(who)
  await db.user.update({ where: { id: a.id }, data: { deactivatedAt: NOW } }); expect(await names()).toEqual([])
  await db.user.update({ where: { id: a.id }, data: { deactivatedAt: null } }); expect(await names()).toEqual(who)
  await db.classMembership.update({ where: { id: m.membershipId }, data: { mistakeActionId: m.startActionId } }); expect(await names()).toEqual([])
  await db.classMembership.update({ where: { id: m.membershipId }, data: { mistakeActionId: null } })
  await db.classMembership.update({ where: { id: m.membershipId }, data: { result: 'PASSED', resultAt: NOW, resultActionId: m.startActionId } }); expect(await names()).toEqual(who) // 2.7
})
it('waits while an own makeup exam is open, and says how many', async () => {
  const [a, b] = s.students
  await sit(a, exam, 2); await sit(b, exam, 2)
  const from = new Date(NOW.getTime() - 1_800_000), m = await makeup(s, a.id, exam, from)
  await db.exam.update({ where: { id: exam }, data: { releasedAt: new Date('2027-03-01T00:00:00Z') } }) // Written down before the makeup exam
  await sit(a, exam, 2, a.e[0], { id: m, at: from })
  const v = await view()
  expect(inMessage(v)).toEqual([await nameOf(b.id)]); expect(v.openMakeups).toBe(1)
  const later = new Date(NOW.getTime() + 3 * 3_600_000), after = await view(exam, later)
  expect(inMessage(after).length).toBe(2); expect(after.openMakeups).toBe(0); expect(after.classes[0].changedAt).not.toBeNull()
  await db.examMakeup.update({ where: { id: m }, data: { withdrawnAt: NOW } })
  expect((await view()).openMakeups).toBe(0); expect((await names()).length).toBe(2) // Withdrawn: the first attempt again
})
it('shows a transferred student only with the new class, for a shared and for another offering', async () => {
  const [a, b] = s.students
  await sit(a, exam, 2)
  const sub = await db.offering.findUniqueOrThrow({ where: { id: o }, include: { subject: true } })
  const shared = await klass(s.yearId, 1, [`${sub.subject.name}@1`], { [`${sub.subject.name}@1`]: o })
  const old = await db.enrollment.findUniqueOrThrow({ where: { id: a.e[0] } })
  const m = await db.classMembership.create({ data: { studentId: a.id, classId: shared.id, kind: 'SUBJECT_ONLY', startedOn: toColumn('2027-03-01'), startActionId: old.startActionId, openedAt: NOW } })
  await db.enrollment.update({ where: { id: old.id }, data: { membershipId: m.id } })
  const v = await view()
  expect(inMessage(v)).toEqual([]); expect(inMessage(v, shared.id)).toEqual([await nameOf(a.id)])
  // Another offering of the same subject, with its own exam that the student did not take
  const other = await gradeSchool(0, ['فقه@1']), oo = other.offerings[0], theirs = other.exams[oo].midterm
  await sit(b, exam, 2)
  const was = await db.enrollment.findUniqueOrThrow({ where: { id: b.e[0] } }), day = toColumn('2027-03-01')
  await db.enrollment.update({ where: { id: was.id }, data: { endedOn: day, endKind: 'TRANSFERRED', endActionId: was.startActionId } })
  const m2 = await db.classMembership.create({ data: { studentId: b.id, classId: other.classId, kind: 'SUBJECT_ONLY', startedOn: day, startActionId: was.startActionId, openedAt: NOW } })
  await db.enrollment.create({ data: { studentId: b.id, membershipId: m2.id, offeringId: oo, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: day, startActionId: was.startActionId, transferredFromId: was.id } })
  expect(await names()).toEqual([])
  expect(await names(other.classId, theirs)).toEqual([await nameOf(b.id)])
  // 5.4 for a moved grade: admin changes it in the old class
  const changed = async () => (await view(theirs)).classes.find((c) => c.id === other.classId)!.changedAt
  expect(await changed()).toBeNull()
  const correctedAt = new Date('2027-05-18T00:00:00Z'), before = new Date('2027-05-01T00:00:00Z')
  await db.exam.update({ where: { id: exam }, data: { correctedAt: before } }); expect(await changed()).toBeNull()
  await db.exam.update({ where: { id: exam }, data: { correctedAt } }); expect(await changed()).toEqual(correctedAt)
  await enter(b.e[0], '39'); expect(await names(other.classId, theirs)).toEqual([]); expect(await changed()).toEqual(NOW)
})
it('accepts IDs in capital letters, as the database does', async () => {
  await sit(s.students[0], exam, 2)
  const v = await getReadyExam(exam.toUpperCase(), s.classId.toUpperCase(), NOW)
  expect(typeof v === 'string' ? v : inMessage(v)).toEqual([await nameOf(s.students[0].id)])
  const list = await getReadyResults({ class: s.classId.toUpperCase() }, NOW); expect(list.exams.every((e) => e.classes.length === 1)).toBe(true)
})
it('has no limit for the names: 500 students with full marks, and 0', async () => {
  const empty = await view(); expect(empty.classes[0].message).toBeNull()
  for (let i = 0; i < 500; i++) await enter((await student(s.admin, s.classId, [o])).e[0], '40')
  const message = (await view()).classes[0].message!
  expect(message.split('\n').filter((l) => /^\u200F\d+\. /.test(l)).length).toBe(500); expect(message).toContain('\u200F500. ')
})
it('gives the saved names, sorted, the same name twice', async () => {
  const c = await student(s.admin, s.classId, s.offerings)
  for (const [i, x] of [...s.students, c].entries()) { await sit(x, exam, 2); await db.user.update({ where: { id: x.id }, data: { fullName: ['يوسف علي', 'أحمد علي', 'أحمد علي'][i] } }) }
  expect(await names()).toEqual(['أحمد علي', 'أحمد علي', 'يوسف علي'])
})
it('refuses what is not ready, and offers it again after a cancelled exam was restored', async () => {
  expect(await getReadyExam(exam, undefined, new Date('2026-09-02T00:00:00Z'))).toBe('NOT_READY')
  expect(await getReadyExam(exam, s.next.id, NOW)).toBe('NOT_FOUND')
  expect(await getReadyExam('nonsense', undefined, NOW)).toBe('NOT_FOUND')
  expect(await getReadyExam(s.classId, undefined, NOW)).toBe('NOT_FOUND')
  await db.exam.update({ where: { id: exam }, data: { cancelledAt: NOW } }); expect(await getReadyExam(exam, undefined, NOW)).toBe('NOT_READY')
  expect((await getMarks([exam], null, NOW))[exam]).toBeUndefined()
  await db.exam.update({ where: { id: exam }, data: { cancelledAt: null } }); expect((await view()).id).toBe(exam)
})
it('changes its mark with every change that the page shows, and not without one', async () => {
  const [a] = s.students, mark = async () => (await getMarks([exam], null, NOW))[exam]
  await sit(a, exam, 2)
  let last = await mark(); expect(await mark()).toBe(last); expect(last).toBe((await view()).mark)
  const changed = async (run: () => Promise<unknown>) => { await run(); const next = await mark(); expect(next).not.toBe(last); last = next }
  await changed(() => db.user.update({ where: { id: a.id }, data: { fullName: 'اسم جديد' } }))
  await changed(() => enter(a.e[0], '1'))
  await changed(() => db.class.update({ where: { id: s.classId }, data: { name: `صف جديد ${n}` } }))
  const file = (await view()).answersMark, [q] = await db.examQuestion.findMany({ where: { examId: exam } })
  await changed(() => db.exam.update({ where: { id: exam }, data: { correctedAt: new Date(NOW.getTime() - 60_000) } }))
  expect((await view()).answersMark).toBe(file) // Only the note changed, the file did not
  await changed(() => db.examQuestion.update({ where: { id: q.id }, data: { state: 'REMOVED' } }))
  expect((await view()).answersMark).not.toBe(file)
  expect((await view()).correctedAt).not.toBeNull()
})
it('filters by class, subject and exam together, with only the message of this class', async () => {
  const all = await getReadyResults({ class: s.classId }, NOW)
  expect(all.exams.length).toBe(4); expect(all.exams.every((e) => e.classes.length === 1 && e.classes[0].id === s.classId)).toBe(true)
  const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: o } })
  expect((await getReadyResults({ class: s.classId, subject: subjectId, exam: 'FINAL' }, NOW)).exams.map((e) => e.id)).toEqual([s.exams[o].final])
  expect((await getReadyResults({ class: s.next.id }, NOW)).empty).toBe('FILTER')
  expect((await getReadyResults({ class: 'x', exam: ['a'], page: '-3' }, NOW)).page).toBe(1)
  await db.exam.updateMany({ data: { cancelledAt: NOW } }); expect((await getReadyResults({}, NOW)).empty).toBe('NONE')
})
it('says when grades changed after the release, and not before', async () => {
  const [a] = s.students, attemptId = await sit(a, exam, 1), changed = async () => (await view()).classes[0].changedAt
  const early = new Date('2027-05-11T09:00:00Z'), late = new Date('2027-05-19T09:00:00Z') // Released on 2027-05-11 at 10:00
  expect(await changed()).toBeNull()
  await enter(a.e[0], '30', exam, early); expect(await changed()).toBeNull()
  await enter(a.e[0], null, exam, early)
  const use = (number: number, points: string, decidedAt: Date) => db.examResultDecision.create({ data: { enrollmentId: a.e[0], offeringId: o, examId: exam, number, kind: 'USED', attemptId, points, total: '20', decidedById: s.admin, decidedAt } })
  await db.gradeRelease.create({ data: { enrollmentId: a.e[0], releasedAt: late, releasedById: s.admin } })
  await use(1, '10', late); expect(await changed()).toBeNull() // The final release writes down the same result
  await db.examAnswer.updateMany({ where: { attemptId }, data: { optionKey: 1 } }); expect(await names()).toEqual([]) // Corrected, but it waits for admin (2.3)
  await use(2, '20', new Date(late.getTime() + 1000)); expect(await names()).toEqual([await nameOf(a.id)]); expect(await changed()).toEqual(new Date(late.getTime() + 1000))
  await enter(a.e[0], '40'); expect(await changed()).toEqual(NOW)
})
it('cannot write in its transaction (5.7)', async () => {
  await expect(db.$transaction(async (tx) => { await tx.$executeRaw`SET TRANSACTION READ ONLY`; await tx.user.updateMany({ data: { fullName: 'x' } }) }, { isolationLevel: 'RepeatableRead' })).rejects.toThrow(/read-only/)
})
