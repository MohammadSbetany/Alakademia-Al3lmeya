import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Semester } from '@/generated/prisma/enums'
import { offeringAccess } from '@/lib/academics/access'
import { db } from '@/lib/db'
import {
  copySources, countRequests, findExam, findExamPage, makeupRequests, makeupStudents, type ExamDetails,
} from '@/lib/db/queries/exam-pages'
import type { Viewer } from '@/lib/db/queries/question-bank'
import { klass, member, user, type TestClass } from '../academics/world'
import {
  content, newExam, newMakeup, newQuestion, newRequest, newVersion, NOVEMBER, publish, published, putIn,
  school, starts, T, type School,
} from './world'

const NOW = T('11-10T10:00') // While the exam runs
const RELEASED = T('11-12T08:00')
const admin = (s: School): Viewer => ({ id: s.admin, role: 'ADMIN' })
const teacher = (s: School): Viewer => ({ id: s.teacher, role: 'TEACHER' })
const page = async (v: Viewer, examId: string, now = NOW): Promise<ExamDetails> => (await findExamPage(db, v, examId, now))!
const nameOf = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
const classOf = async (s: School) => (await db.class.findUniqueOrThrow({ where: { id: s.classId } })).name
const decide = (id: string, data: object) => db.makeupRequest.update({ where: { id }, data: { decidedAt: NOW, ...data } })

/** Another offering of the same subject, with its own teacher */
async function otherOffering(s: School, semester: Semester = 'SECOND') {
  const { academicYearId, subjectId } = await db.offering.findUniqueOrThrow({ where: { id: s.offeringId } })
  const { id: offeringId } = await db.offering.create({ data: { academicYearId, subjectId, semester } })
  const id = await user('TEACHER')
  await db.teacherAssignment.create({
    data: { offeringId, teacherId: id, startedOn: new Date('2026-09-01'), startedById: s.admin },
  })
  return { offeringId, teacher: { id, role: 'TEACHER' } satisfies Viewer }
}
/** Another class of the same academic year */
const otherClass = async (s: School): Promise<TestClass> =>
  klass((await db.class.findUniqueOrThrow({ where: { id: s.classId } })).academicYearId, 1, [])

/** Takes the enrollment out of its class into another one */
async function move(s: School, studentId: string, to: TestClass, mistake = false) {
  const enrollment = await db.enrollment.findFirstOrThrow({ where: { studentId, offeringId: s.offeringId } })
  const { id: toMembershipId } = await member(studentId, to, [], '2026-10-01', { kind: 'SUBJECT_ONLY' })
  const { id: actionId } = await db.studentAction.create({ data: { studentId, createdAt: T('10-01T08:00') } })
  await db.enrollmentMove.create({
    data: { enrollmentId: enrollment.id, fromMembershipId: enrollment.membershipId, toMembershipId, movedOn: new Date('2026-10-01'), actionId },
  })
  await db.enrollment.update({ where: { id: enrollment.id }, data: { membershipId: toMembershipId } })
  if (mistake) await markMistake(toMembershipId, studentId)
}
async function markMistake(id: string, studentId: string) {
  const { id: mistakeActionId } = await db.studentAction.create({ data: { studentId, createdAt: T('10-02T08:00') } })
  await db.classMembership.update({ where: { id }, data: { mistakeActionId } })
}

describe('the questions of an exam', () => {
  it('come in their order with answer, points, number and total (8.8)', async () => {
    const s = await school(0)
    const [first, second, third] = [content(), content(undefined, { correct: 3, difficulty: 'HARD' }), content()]
    const ids: string[] = []
    for (const c of [first, second, third]) ids.push(await newQuestion(s, c))
    const rows = [
      await putIn(s.midterm, ids[0], { points: '2.5' }), await putIn(s.midterm, ids[1]), await putIn(s.midterm, ids[2], { points: '0.25' }),
    ]
    await db.examQuestion.update({ where: { id: rows[0] }, data: { position: 9 } })
    for (const v of [admin(s), teacher(s)]) {
      const found = await page(v, s.midterm)
      expect(found.questions.map(({ id }) => id)).toEqual([rows[1], rows[2], rows[0]])
      expect(found).toMatchObject({ questionCount: 3, totalPoints: '3.75', percentage: '40', missing: ['dates', 'duration'], started: false })
      const [{ optionKeys, correctKey, ...shown }] = found.questions
      expect(shown).toEqual({
        id: rows[1], questionId: ids[1], version: 1, newerVersion: null, points: '1', text: second.text, options: second.options,
        difficulty: 'HARD', hidden: false, removed: false, uses: [], usedElsewhere: false,
      })
      expect(optionKeys.indexOf(correctKey)).toBe(second.correct)
    }
  })

  it('show removed ones only to admin, and dropped ones to nobody (10.5)', async () => {
    const s = await school(0)
    await published(s, 1)
    const removed = await putIn(s.midterm, await newQuestion(s), { state: 'REMOVED', points: 5 })
    await putIn(s.midterm, await newQuestion(s), { state: 'DROPPED' })
    const [forAdmin, forTeacher] = [await page(admin(s), s.midterm), await page(teacher(s), s.midterm)]
    expect(forAdmin.questions.map((q) => q.removed)).toEqual([false, true])
    expect(forAdmin.questions[1].id).toBe(removed)
    expect(forTeacher.questions).toHaveLength(1)
    expect(JSON.stringify(forTeacher)).not.toContain(removed)
    for (const found of [forAdmin, forTeacher]) expect(found).toMatchObject({ questionCount: 1, totalPoints: '1' })
  })

  it('keep their version, and name a newer one of the bank until a student starts (8.9), and hidden ones (4.6)', async () => {
    const s = await school(1)
    const [id] = await published(s, 2)
    const { text } = await db.questionVersion.findFirstOrThrow({ where: { questionId: id } })
    await newVersion(s, id, content())
    await db.question.update({ where: { id }, data: { hiddenAt: NOW } })
    const marks = async () => (await page(teacher(s), s.midterm)).questions.map((q) => [q.version, q.newerVersion, q.hidden])
    expect((await page(teacher(s), s.midterm)).questions[0].text).toBe(text)
    expect(await marks()).toEqual([[1, 2, true], [1, null, false]])
    await starts(s.midterm, s.students[0])
    expect(await marks()).toEqual([[1, null, true], [1, null, false]])
    expect((await page(teacher(s), s.midterm)).started).toBe(true)
  })

  it('do not call a version of a correction in this exam only a newer one of the bank', async () => {
    const s = await school(0)
    const [questionId] = await published(s, 1)
    const version = await newVersion(s, questionId, content('مصحح'), s.midterm)
    await db.examQuestion.updateMany({ where: { questionId }, data: { version } })
    expect((await page(admin(s), s.midterm)).questions[0]).toMatchObject({ version: 2, newerVersion: null, text: 'مصحح' })
  })

  it('tell of other exams only what the viewer may know (2.7)', async () => {
    const s = await school(0)
    const other = await otherOffering(s)
    const id = await newQuestion(s)
    const foreign = await newExam(other.offeringId, { type: 'FINAL', percentage: 40 })
    for (const exam of [s.midterm, s.final, foreign]) await putIn(exam, id)
    const uses = async (v: Viewer, now = NOW) => {
      const [question] = (await page(v, s.midterm, now)).questions
      return { exams: question.uses.map((use) => use.examId).sort(), elsewhere: question.usedElsewhere }
    }
    expect(await uses(admin(s))).toEqual({ exams: [s.final, foreign].sort(), elsewhere: false })
    expect(await uses(teacher(s))).toEqual({ exams: [s.final], elsewhere: false })
    await publish(foreign)
    expect(await uses(teacher(s))).toEqual({ exams: [s.final], elsewhere: false })
    expect(await uses(teacher(s), RELEASED)).toEqual({ exams: [s.final], elsewhere: true })
    expect((await page(teacher(s), s.midterm, RELEASED)).questions[0].uses[0]).toEqual({
      examId: s.final, type: 'FINAL', name: null, classes: [expect.any(String)], semester: 'FIRST', year: '2026-2027', version: 1,
    })
  })
})

describe('who may open an exam (14.3)', () => {
  it('a wrong ID and an exam of others look the same', async () => {
    const [s, other] = [await school(0), await school(0)]
    for (const find of [findExam, findExamPage]) {
      for (const id of [other.midterm, randomUUID(), 'x', '']) expect(await find(db, teacher(s), id, NOW)).toBeNull()
      for (const id of [randomUUID(), 'x']) expect(await find(db, admin(s), id, NOW)).toBeNull()
      expect(await find(db, admin(s), other.midterm, NOW)).toMatchObject({ id: other.midterm, subjectId: other.subjectId })
    }
    await db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: new Date('2026-10-01'), endedById: s.admin } })
    expect(await findExamPage(db, teacher(s), s.midterm, NOW)).toBeNull()
    expect(await copySources(db, teacher(s), s.midterm)).toEqual([])
  })
})

describe('the release line (12.4)', () => {
  it('has the moment and the undecided requests, until the release', async () => {
    const s = await school(1)
    const release = async (now = NOW) => (await page(teacher(s), s.midterm, now)).release
    expect(await release()).toBeNull() // A draft
    await published(s, 1)
    expect(await release()).toEqual({ at: T('11-11T12:00'), undecided: 0 })
    const request = await newRequest(s, s.students[0])
    expect(await release(RELEASED)).toMatchObject({ undecided: 1 })
    await decide(request, { decision: 'REJECTED', decidedById: s.admin })
    expect(await release(RELEASED)).toBeNull()
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: NOW } })
    expect(await release()).toBeNull()
    expect(await page(teacher(s), s.midterm)).toMatchObject({ state: 'CANCELLED' })
  })
})

describe('makeup exams, requests and questions before the exam', () => {
  const PERIOD = { startsAt: T('11-15T09:00'), endsAt: T('11-15T12:00') }

  it('a teacher sees only names, classes and dates (11.11)', async () => {
    const s = await school(2)
    await published(s, 1)
    const [one, two] = s.students
    const id = await newMakeup(s, one, PERIOD.startsAt, PERIOD.endsAt)
    const withdrawn = await newMakeup(s, two, PERIOD.startsAt, PERIOD.endsAt, { withdrawnAt: NOW })
    const request = await newRequest(s, one)
    await decide(request, { decision: 'REJECTED', note: 'سري', decidedById: s.admin })
    await starts(s.midterm, one, id)
    const dates = { name: await nameOf(one), className: await classOf(s), ...PERIOD }

    const forTeacher = await page(teacher(s), s.midterm)
    expect(forTeacher.makeups).toEqual([{ ...dates, admin: null }])
    expect(forTeacher.requests).toEqual([])
    const sent = JSON.stringify(forTeacher)
    for (const secret of ['مرض', 'سري', one, two, id, withdrawn, request, await nameOf(two)]) expect(sent).not.toContain(secret)

    const forAdmin = await page(admin(s), s.midterm)
    expect(forAdmin.makeups).toHaveLength(2)
    expect(forAdmin.makeups).toContainEqual({ ...dates, admin: { id, studentId: one, withdrawnAt: null, started: true } })
    expect(forAdmin.makeups).toContainEqual(
      { ...dates, name: await nameOf(two), admin: { id: withdrawn, studentId: two, withdrawnAt: NOW, started: false } }
    )
    expect(forAdmin.requests).toMatchObject([{ id: request, reason: 'مرض', note: 'سري', started: true }])
  })

  it('everyone gets exactly these fields (§12)', async () => {
    const s = await school(1)
    await published(s, 1)
    const fields = [
      'classes', 'durationMinutes', 'endsAt', 'id', 'intro', 'makeups', 'missing', 'name', 'offeringId', 'outside', 'percentage',
      'questionCount', 'questions', 'release', 'requests', 'semester', 'shuffleOptions', 'shuffleQuestions', 'started', 'startsAt',
      'state', 'subject', 'subjectId', 'totalPoints', 'type', 'year',
    ]
    for (const v of [admin(s), teacher(s)]) expect(Object.keys(await page(v, s.midterm)).sort()).toEqual(fields)
  })

  it('the questions before the exam come in their order, without retired ones (16.1)', async () => {
    const s = await school(0)
    const add = (position: number, text: string, data = {}) => db.examIntroQuestion.create({
      data: { seriesId: randomUUID(), examId: s.midterm, position, type: 'OPEN', text, boxes: [], required: true, createdAt: NOW, ...data },
    })
    const second = await add(2, 'ثان')
    const first = await add(1, 'أول', { type: 'CHECKBOXES', boxes: ['موافق'], required: false })
    await add(3, 'قديم', { retiredAt: NOW })
    expect((await page(teacher(s), s.midterm)).intro).toEqual([
      { id: first.id, type: 'CHECKBOXES', text: 'أول', boxes: ['موافق'], required: false },
      { id: second.id, type: 'OPEN', text: 'ثان', boxes: [], required: true },
    ])
  })
})

describe('exams to copy from (8.6)', () => {
  it('are those of the same subject that the viewer may open', async () => {
    const [s, foreign] = [await school(0), await school(0)]
    const other = await otherOffering(s)
    const [shared, removed, free] = [await newQuestion(s), await newQuestion(s), await newQuestion(s)]
    const hidden = await newQuestion(s, undefined, { hiddenAt: NOW })
    await putIn(s.midterm, shared)
    await putIn(s.midterm, removed, { state: 'REMOVED' })
    for (const id of [shared, removed, hidden, free]) await putIn(s.final, id)
    await putIn(s.final, await newQuestion(s), { state: 'DROPPED' })
    const later = await newExam(other.offeringId, { type: 'FINAL', percentage: 40 })
    await putIn(later, free)
    await newExam(s.offeringId) // Empty
    await published(foreign, 1)

    const final = { id: s.final, type: 'FINAL', name: null, classes: [expect.any(String)], semester: 'FIRST', year: '2026-2027', questionCount: 4, available: 1 }
    expect(await copySources(db, teacher(s), s.midterm)).toEqual([final])
    expect(await copySources(db, admin(s), s.midterm)).toEqual([
      { ...final, id: later, classes: [], semester: 'SECOND', questionCount: 1 }, final,
    ])
    // The ID of an exam of others in the address
    expect(await copySources(db, other.teacher, s.midterm)).toEqual([])
    expect(await copySources(db, admin(s), 'x')).toEqual([])
  })
})

describe('the class of a student (7.7)', () => {
  it('is the class of the saved enrollment, now or at the end', async () => {
    const s = await school(4)
    await published(s, 1)
    const [stays, moved, byMistake, never] = s.students
    const second = await otherClass(s)
    await move(s, moved, second)
    await move(s, byMistake, second, true)
    const { membershipId } = await db.enrollment.findFirstOrThrow({ where: { studentId: never } })
    await markMistake(membershipId, never)
    const left = await user('STUDENT', 'غادر')
    await member(left, second, [s.offeringId], '2026-09-01', { leftOn: '2026-10-10' })
    const gone = await user('STUDENT', 'موقوف')
    await member(gone, second, [s.offeringId], '2026-09-01')
    await db.user.update({ where: { id: gone }, data: { deactivatedAt: NOW } })
    await newMakeup(s, stays, T('11-15T09:00'), T('11-15T12:00'))
    await newMakeup(s, moved, T('11-09T09:00'), T('11-09T12:00')) // Ended

    const first = await classOf(s)
    const list = await makeupStudents(db, admin(s), s.midterm, NOW)
    const row = async (id: string, className: string, marks = {}) =>
      ({ id, name: await nameOf(id), className, left: false, deactivated: false, waiting: false, idLast4: null, ...marks })
    expect(new Set(list)).toEqual(new Set([
      await row(stays, first, { waiting: true }), await row(byMistake, first, { left: true }), await row(moved, second.name),
      await row(left, second.name, { left: true }), await row(gone, second.name, { deactivated: true }),
    ]))
    // The same answer as the check of giveMakeups()
    for (const id of [...s.students, left, gone]) {
      const { status } = await offeringAccess(db, id, s.offeringId)
      const found = list.find((student) => student.id === id)
      expect(status).toBe(found ? (found.left ? 'LEFT' : 'CURRENT') : 'NONE')
    }
    expect(await makeupStudents(db, teacher(s), s.midterm, NOW)).toEqual([])

    await newMakeup(s, byMistake, T('11-16T09:00'), T('11-16T12:00'))
    const classes = Object.fromEntries((await page(teacher(s), s.midterm)).makeups.map((m) => [m.name, m.className]))
    expect(classes).toEqual({ [await nameOf(stays)]: first, [await nameOf(moved)]: second.name, [await nameOf(byMistake)]: first })
  })

  it('tells two students with the same name apart', async () => {
    const s = await school(3)
    await db.user.updateMany({ where: { id: { in: s.students.slice(0, 2) } }, data: { fullName: 'الاسم نفسه' } })
    const list = await makeupStudents(db, admin(s), s.midterm, NOW)
    expect(list.map((student) => student.idLast4).sort()).toEqual(['0000', '0000', null])
  })
})

describe('the requests (11.9)', () => {
  it('come undecided first and oldest first, without cancelled exams, and only for admin', async () => {
    const s = await school(3)
    const cancelled = await school(1)
    for (const t of [s, cancelled]) await published(t, 1)
    await db.exam.update({ where: { id: cancelled.midterm }, data: { cancelledAt: NOW } })
    await newRequest(cancelled, cancelled.students[0])
    const send = async (studentId: string, day: string) => {
      const id = await newRequest(s, studentId)
      await db.makeupRequest.update({ where: { id }, data: { createdAt: T(`${day}T08:00`) } })
      return id
    }
    const [one, two, three] = s.students
    const accepted = await send(one, '11-02')
    const makeupId = await newMakeup(s, one, NOVEMBER.startsAt, NOVEMBER.endsAt, { withdrawnAt: NOW })
    await decide(accepted, { decision: 'ACCEPTED', makeupId, decidedById: s.admin })
    const newest = await send(two, '11-09')
    const oldest = await send(three, '11-05')
    await starts(s.midterm, two)

    const all = (await makeupRequests(db, admin(s), 1)).rows
    expect(all.map(({ decision }) => decision !== null)).toEqual(all.map((_, i) => i >= 2)) // Older ones of other tests too
    expect(all.map(({ examId }) => examId)).not.toContain(cancelled.midterm)
    const rows = all.filter(({ examId }) => examId === s.midterm)
    expect(rows.map(({ id, started }) => [id, started])).toEqual([[oldest, false], [newest, true], [accepted, false]])
    expect(rows[0]).toEqual({
      id: oldest, examId: s.midterm, type: 'MIDTERM', examName: null, semester: 'FIRST', year: '2026-2027',
      subject: (await db.subject.findUniqueOrThrow({ where: { id: s.subjectId } })).name,
      studentId: three, name: await nameOf(three), className: await classOf(s), reason: 'مرض', sentAt: T('11-05T08:00'),
      started: false, decision: null, note: null, makeup: null,
    })
    expect(rows[2]).toMatchObject({
      decision: 'ACCEPTED', makeup: { startsAt: NOVEMBER.startsAt, endsAt: NOVEMBER.endsAt, withdrawn: true },
    })
    expect(await countRequests(db, admin(s))).toBe(2)
    expect(await countRequests(db, teacher(s))).toBe(0)
    expect(await makeupRequests(db, teacher(s), 1)).toEqual({ rows: [], total: 0, page: 1, pages: 1 })
  })

  it('have pages of 20', async () => {
    const s = await school(21)
    await published(s, 1)
    const before = (await makeupRequests(db, admin(s), 1)).total
    for (const id of s.students) await newRequest(s, id)
    const pages = [await makeupRequests(db, admin(s), 1), await makeupRequests(db, admin(s), 9)]
    expect(pages.map(({ rows, page: shown }) => [rows.length, shown])).toEqual([[20, 1], [before + 1, 2]])
    expect(new Set(pages.flatMap(({ rows }) => rows.map(({ id }) => id))).size).toBe(before + 21)
  })
})
