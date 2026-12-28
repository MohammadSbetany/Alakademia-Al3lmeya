import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { closingExams, practiceList, practiceState, practiceSubjects } from '@/lib/db/queries/practice-exams'
import { examName } from '@/lib/practice/rules'
import { klass, member, subject, user, year } from '../academics/world'
import { newExam, newMakeup, newRequest, publish, school, T, type School } from '../exams/world'
import { bank, HOUR } from './world'

const date = (day: string) => new Date(`${day}T00:00:00Z`)

describe('the subjects of a student (1.1, 1.2)', () => {
  let y: string
  beforeAll(async () => {
    y = await year(2030)
  })
  const subjectsOf = async (id: string) => (await practiceSubjects(db, id)).map(({ name, active }) => `${name}${active ? '' : ' -'}`)
  const mistake = async (studentId: string, membershipId: string) => {
    const action = await db.studentAction.create({ data: { studentId, createdAt: date('2030-10-01') } })
    await db.classMembership.update({ where: { id: membershipId }, data: { mistakeActionId: action.id } })
  }

  it('are each subject once, the active ones first, also ended, stopped and removed ones', async () => {
    const id = await user('STUDENT')
    const old = await klass(y, 1, ['ب@1', 'ث@1'])
    const now = await klass(y, 1, ['ت@1', 'ب@2', 'أ@1', 'ج@1'])
    await member(id, old, old.all, '2030-09-01', { leftOn: '2030-10-01' })
    const { enrollments } = await member(id, now, [now.o['ت@1'], now.o['ب@2'], now.o['أ@1']], '2030-10-01')
    await db.subject.update({ where: { id: await subject('ت') }, data: { stoppedAt: date('2030-11-01') } })
    const action = await db.studentAction.create({ data: { studentId: id, createdAt: date('2030-11-01') } })
    await db.enrollment.update({
      where: { id: enrollments[now.o['أ@1']] }, data: { endedOn: date('2030-11-01'), endKind: 'SUBJECT_REMOVED', endActionId: action.id },
    })
    // Not the subject of the class in which the student never had an enrollment
    expect(await subjectsOf(id)).toEqual(['ب', 'ت', 'أ -', 'ث -'])
    expect(await practiceSubjects(db, id, await subject('أ'))).toMatchObject([{ name: 'أ' }])
    expect(await practiceSubjects(db, id, await subject('ج'))).toEqual([])
    expect(await practiceSubjects(db, id, randomUUID())).toEqual([])
    expect(await subjectsOf(await user('STUDENT'))).toEqual([])
  })

  it('are not those of a membership by mistake, but the time in an earlier class counts', async () => {
    const id = await user('STUDENT')
    const [first, second] = [await klass(y, 1, ['نقل@1']), await klass(y, 1, ['خطأ@1'])]
    const from = await member(id, first, [], '2030-09-01', { leftOn: '2030-10-01' })
    // The enrollment moved with the student into the second class
    const to = await member(id, second, [first.all[0], second.all[0]], '2030-10-01')
    const action = await db.studentAction.create({ data: { studentId: id, createdAt: date('2030-10-01') } })
    await db.enrollmentMove.create({
      data: { enrollmentId: to.enrollments[first.all[0]], fromMembershipId: from.id, toMembershipId: to.id, movedOn: date('2030-10-01'), actionId: action.id },
    })
    expect(await subjectsOf(id)).toEqual(['خطأ', 'نقل'])
    expect(await subjectsOf(await user('STUDENT'))).toEqual([]) // The move opens nothing for others
    await mistake(id, to.id)
    expect(await subjectsOf(id)).toEqual(['نقل -'])
    await mistake(id, from.id)
    expect(await subjectsOf(id)).toEqual([])
  })
})

describe('the exams that close practice (Requirement 2)', () => {
  let s: School
  let id: string
  const [START, END] = [T('11-10T09:00'), T('11-10T12:00')]
  const before = (moment: Date) => new Date(moment.getTime() - 1)
  /** The names of the closing exams, with the end */
  const closing = async (now: Date, studentId = id, subjectId: string | undefined = s.subjectId) =>
    (await closingExams(db, studentId, now, subjectId)).map((e) => `${examName(e)} ${e.endsAt.toISOString().slice(5, 16)}`)
  beforeAll(async () => {
    s = await school(3)
    id = s.students[0]
    await publish(s.midterm)
  })
  const MIDTERM = 'امتحان نصفي 11-10T12:00'

  it('are those of the student in the subject, from the start until the last millisecond', async () => {
    expect(await closing(before(START))).toEqual([])
    expect(await closing(START)).toEqual([MIDTERM])
    expect(await closing(before(END))).toEqual([MIDTERM])
    expect(await closing(END)).toEqual([])
    expect(await closing(START, id, randomUUID())).toEqual([])
    expect(await closing(START, (await school(1)).students[0])).toEqual([]) // 2.6
  })

  it('are not demo exams, drafts and cancelled ones, and the latest end comes first', async () => {
    const day = { startsAt: START, endsAt: T('11-10T20:00') }
    const demo = await newExam(s.offeringId, { type: 'DEMO' })
    await publish(demo, day)
    await db.exam.update({ where: { id: s.final }, data: { ...day, durationMinutes: 60 } })
    expect(await closing(START)).toEqual([MIDTERM])
    const other = await newExam(s.offeringId, { type: 'ADDITIONAL', name: 'إضافي', percentage: 10 })
    await publish(other, day)
    expect(await closing(START)).toEqual(['إضافي 11-10T20:00', MIDTERM])
    await db.exam.update({ where: { id: other }, data: { cancelledAt: START } }) // 2.8
    expect(await closing(START)).toEqual([MIDTERM])
  })

  it('count in the period of the latest makeup exam, also after the enrollment ended (2.2)', async () => {
    const [, other, left] = s.students
    await newMakeup(s, other, T('11-12T09:00'), T('11-12T10:00'))
    expect(await closing(START, other)).toEqual([])
    expect(await closing(T('11-12T09:30'), other)).toEqual(['امتحان نصفي 11-12T10:00'])
    expect(await closing(T('11-12T09:30'))).toEqual([]) // Not for the others
    await db.examMakeup.updateMany({ where: { studentId: other }, data: { withdrawnAt: T('11-02T08:00') } })
    expect(await closing(START, other)).toEqual([MIDTERM])

    await newMakeup(s, left, T('11-14T09:00'), T('11-14T10:00'))
    const action = await db.studentAction.create({ data: { studentId: left, createdAt: T('11-05T08:00') } })
    const end = { endedOn: date('2026-11-05'), endKind: 'LEFT' as const, endActionId: action.id }
    await db.enrollment.updateMany({ where: { studentId: left }, data: end })
    await db.classMembership.updateMany({ where: { studentId: left }, data: end })
    expect(await closing(T('11-14T09:30'), left)).toEqual(['امتحان نصفي 11-14T10:00'])
  })

  it('count while an attempt is running, but not for a request or after the release (2.3, 2.4)', async () => {
    const x = await school(2)
    const [runner, asks] = x.students
    await publish(x.midterm)
    const enrollment = await db.enrollment.findFirstOrThrow({ where: { studentId: runner } })
    const attempt = { examId: x.midterm, studentId: runner, enrollmentId: enrollment.id, questionOrder: [] }
    await db.examAttempt.create({ data: { ...attempt, startedAt: START, endsSetAt: START, endsAt: T('11-10T10:00') } })
    await newMakeup(x, runner, T('11-20T09:00'), T('11-20T10:00')) // For a later day, during the attempt
    expect(await closing(T('11-10T09:59'), runner, x.subjectId)).toEqual(['امتحان نصفي 11-10T10:00'])
    expect(await closing(T('11-10T10:00'), runner, x.subjectId)).toEqual([])
    // Admin cancels the exam and can restore it. Practice would show the answers meanwhile
    await db.exam.update({ where: { id: x.midterm }, data: { cancelledAt: T('11-10T09:30') } })
    expect(await closing(T('11-10T09:59'), runner, x.subjectId)).toEqual(['امتحان نصفي 11-10T10:00'])
    expect(await closing(T('11-10T10:00'), runner, x.subjectId)).toEqual([])
    expect(await closing(T('11-10T09:59'), asks, x.subjectId)).toEqual([])
    await db.exam.update({ where: { id: x.midterm }, data: { cancelledAt: null } })

    await newRequest(x, asks)
    expect(await closing(T('11-10T13:00'), asks, x.subjectId)).toEqual([])
    // Released, and admin sets a later end
    await db.exam.update({ where: { id: x.midterm }, data: { releasedAt: T('11-11T12:00'), endsAt: T('11-15T12:00') } })
    expect(await closing(T('11-13T09:00'), asks, x.subjectId)).toEqual([])
  })
})

describe('practiceState', () => {
  let s: School
  let id: string
  let question: string
  const CREATED = T('11-01T08:00')
  const at = (ms: number) => new Date(CREATED.getTime() + ms)
  let number = 0
  beforeAll(async () => {
    s = await school(2)
    id = s.students[0]
    ;[question] = await bank(s, 1)
  })
  const practice = async (end: Prisma.PracticeExamUncheckedUpdateInput = {}) => {
    const row = { id: randomUUID(), studentId: id, subjectId: s.subjectId, day: date('2026-11-01'), dayNumber: (number += 1), questionCount: 5 }
    await db.practiceExam.create({
      data: { ...row, createdAt: CREATED, questions: { create: { place: 1, questionId: question, version: 1 } } },
    })
    await db.practiceExam.update({ where: { id: row.id }, data: end }) // An exam that ended takes no questions
    return row.id
  }
  const stateOf = async (practiceId: string, now: Date, studentId = id) => {
    const found = await practiceState(db, studentId, practiceId, now)
    return found && (found.state === 'SUBMITTED' ? `SUBMITTED ${found.details}` : found.state)
  }

  it('is open for 24 hours, and the details are open for 24 hours after the submission', async () => {
    const replaced = await practice({ replacedAt: at(1) })
    const submitted = await practice({ submittedAt: at(HOUR), score: 3 })
    const open = await practice()
    expect(await stateOf(open, at(24 * HOUR - 1))).toBe('OPEN')
    expect(await stateOf(open, at(24 * HOUR))).toBe('OVER')
    expect(await stateOf(replaced, at(1))).toBe('OVER')
    expect(await stateOf(submitted, at(25 * HOUR - 1))).toBe('SUBMITTED true')
    expect(await stateOf(submitted, at(25 * HOUR))).toBe('SUBMITTED false')

    // An open exam comes before every other state, and gives nothing about the practice exam
    await publish(s.midterm)
    for (const one of [open, replaced, submitted]) {
      expect(await practiceState(db, id, one, T('11-10T10:00'))).toEqual({ state: 'CLOSED', exam: expect.objectContaining({ type: 'MIDTERM' }) })
    }
    await db.practiceExam.update({ where: { id: open }, data: { replacedAt: at(1) } }) // Only one can be open
  })

  it('is null for another student, an unknown ID, and a subject that is not allowed any more (7.3)', async () => {
    const mine = await practice({ submittedAt: CREATED, score: 0 })
    expect(await stateOf(mine, CREATED, s.students[1])).toBeNull()
    expect(await stateOf(randomUUID(), CREATED)).toBeNull()
    // The list of the other student, who has the same subject
    const none = { unfinished: [], submitted: { items: [], total: 0 } }
    expect((await practiceList(db, id, 1, CREATED)).submitted.total).toBeGreaterThan(0)
    expect(await practiceList(db, s.students[1], 1, CREATED)).toMatchObject({ subjects: [{ id: s.subjectId }], ...none })
    const action = await db.studentAction.create({ data: { studentId: id, createdAt: CREATED } })
    await db.classMembership.updateMany({ where: { studentId: id }, data: { mistakeActionId: action.id } })
    expect(await stateOf(mine, CREATED)).toBeNull()
    expect(await stateOf(mine, T('11-10T10:00'))).toBeNull()
    expect(await practiceList(db, id, 1, CREATED)).toMatchObject({ subjects: [], ...none })
  })
})
