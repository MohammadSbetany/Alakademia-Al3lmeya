import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { examSize, openExams, ownExam, ownExamPage, runningExams } from '@/lib/db/queries/own-exams'
import { newExam, newMakeup, newRequest, NOVEMBER, published, publish, school, T } from '../exams/world'
import { addedByMistake, at, enrollmentOf, leaves, newAttempt, submitted } from './world'

const RELEASED = T('11-11T12:00') // 24 hours after the end
const stateOf = async (examId: string, studentId: string, now: Date) =>
  (await ownExam(db, studentId, examId, now))?.state ?? 'none'

describe('an own exam (1.2)', () => {
  it('is every published exam of the offering, from the day the enrollment starts', async () => {
    const s = await school(2)
    const [a, late] = s.students
    await published(s)
    expect(await stateOf(s.midterm, a, at('08:00'))).toBe('NOT_YET')
    const { id } = await enrollmentOf(s, late)
    await db.enrollment.update({ where: { id }, data: { startedOn: toColumn('2026-11-10') } })
    expect(await stateOf(s.midterm, late, at('09:00'))).toBe('OPEN')
    await db.enrollment.update({ where: { id }, data: { startedOn: toColumn('2026-11-11') } })
    expect(await stateOf(s.midterm, late, at('09:00'))).toBe('none')
    await newMakeup(s, late, at('13:00'), at('14:00'))
    expect(await ownExam(db, late, s.midterm, at('13:00'))).toMatchObject({ state: 'OPEN', enrollmentId: id, endsAt: at('14:00') })
  })

  it('stays after leaving on the day of its end or later, without a new start', async () => {
    const s = await school(3)
    const [before, same, attempt] = s.students
    await published(s)
    await newAttempt(s.midterm, attempt)
    await leaves(before, '2026-11-09')
    await leaves(same, '2026-11-10')
    await leaves(attempt, '2026-11-09')
    expect(await stateOf(s.midterm, before, at('09:30'))).toBe('none')
    expect(await ownExam(db, same, s.midterm, at('09:30'))).toMatchObject({ state: 'MISSED', canStart: false, enrolled: false })
    expect(await stateOf(s.midterm, attempt, at('09:30'))).toBe('RUNNING') // 8.8
    expect(await stateOf(s.midterm, attempt, RELEASED)).toBe('VISIBLE') // 11.6
    // A makeup exam does not need an open enrollment (2.1)
    await newMakeup(s, before, at('13:00'), at('14:00'))
    expect(await ownExam(db, before, s.midterm, at('13:30'))).toMatchObject({ state: 'OPEN', canStart: true, enrolled: false })
  })

  it('counts the day in Hebron, not in UTC', async () => {
    const s = await school(1)
    await publish(s.midterm, { startsAt: T('11-10T20:00'), endsAt: T('11-10T22:30') }) // Ends at 00:30 on November 11
    await leaves(s.students[0], '2026-11-10')
    expect(await stateOf(s.midterm, s.students[0], T('11-10T21:00'))).toBe('none')
  })

  it('is never one of an enrollment that was added by mistake (1.3)', async () => {
    const s = await school(1)
    const [a] = s.students
    await published(s)
    await newAttempt(s.midterm, a)
    await newMakeup(s, a, at('13:00'), at('14:00'))
    await addedByMistake(a)
    for (const now of [at('09:30'), at('13:30'), RELEASED]) expect(await stateOf(s.midterm, a, now)).toBe('none')
    expect(await openExams(db, a, at('09:30'))).toEqual([])
    expect((await ownExamPage(db, a, 'NOW', 1, at('09:30'))).items).toEqual([])
    await addedByMistake(a, false)
    expect(await stateOf(s.midterm, a, at('09:30'))).toBe('RUNNING')
  })

  it('stays with the earlier class when the later one was a mistake', async () => {
    const s = await school(1)
    const [a] = s.students
    await published(s)
    const { id, membershipId: from, startActionId } = await enrollmentOf(s, a)
    const c = await db.class.findUniqueOrThrow({ where: { id: s.classId } })
    const other = await db.class.create({ data: { name: 'صف آخر', academicYearId: c.academicYearId, studyYear: 1 } })
    const to = await db.classMembership.create({
      data: {
        studentId: a, classId: other.id, kind: 'SUBJECT_ONLY', startedOn: toColumn('2026-11-10'), openedAt: at('07:00'),
        startActionId, mistakeActionId: startActionId,
      },
    })
    await db.enrollment.update({ where: { id }, data: { membershipId: to.id } })
    const move = { enrollmentId: id, fromMembershipId: from, toMembershipId: to.id, actionId: startActionId }
    await db.enrollmentMove.create({ data: { ...move, movedOn: toColumn('2026-11-10') } })
    expect(await ownExam(db, a, s.midterm, at('09:30'))).toMatchObject({ state: 'MISSED', enrollmentId: id, enrolled: false })
    await db.classMembership.update({ where: { id: from }, data: { mistakeActionId: startActionId } }) // The earlier class too
    expect(await ownExam(db, a, s.midterm, at('09:30'))).toBeNull()
  })

  it('is nothing for a draft, a cancelled exam, another student and an unknown ID', async () => {
    const [s, other] = [await school(1), await school(1)]
    const [a] = s.students
    await published(s)
    await published(other)
    await db.exam.update({ where: { id: s.final }, data: NOVEMBER }) // A draft can have its dates already
    expect(await stateOf(s.final, a, at('09:30'))).toBe('none')
    expect(await stateOf(other.midterm, a, at('09:30'))).toBe('none')
    expect(await stateOf(randomUUID(), a, at('09:30'))).toBe('none')
    await newAttempt(s.midterm, a)
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: at('09:20') } })
    expect(await stateOf(s.midterm, a, at('09:30'))).toBe('none')
  })
})

describe('the state (1.4)', () => {
  it('without an attempt', async () => {
    const s = await school(1)
    await published(s)
    const states = []
    for (const now of [at('08:59'), at('09:00'), at('11:59'), at('12:00'), RELEASED]) states.push(await stateOf(s.midterm, s.students[0], now))
    expect(states).toEqual(['NOT_YET', 'OPEN', 'OPEN', 'MISSED', 'VISIBLE'])
  })

  it('with an attempt: its deadline needs no request', async () => {
    const s = await school(2)
    const [a, b] = s.students
    await published(s)
    await newAttempt(s.midterm, a)
    await submitted(await newAttempt(s.midterm, b), at('09:20'))
    const states = []
    for (const now of [at('09:59'), at('10:00'), new Date(RELEASED.getTime() - 1), RELEASED]) states.push(await stateOf(s.midterm, a, now))
    expect(states).toEqual(['RUNNING', 'ENDED', 'ENDED', 'VISIBLE'])
    expect(await ownExam(db, b, s.midterm, at('09:20'))).toMatchObject({ state: 'ENDED', canStart: false, lastEndKind: 'SUBMITTED' })
  })

  it('waits for the makeup exam of this student only', async () => {
    const s = await school(2)
    const [a, b] = s.students
    await published(s)
    const first = await newAttempt(s.midterm, a)
    await db.exam.update({ where: { id: s.midterm }, data: { releasedAt: RELEASED } })
    const makeupId = await newMakeup(s, a, T('11-13T09:00'), T('11-13T12:00'))
    const both = async (time: string) => [await stateOf(s.midterm, a, T(time)), await stateOf(s.midterm, b, T(time))]
    expect(await both('11-12T09:00')).toEqual(['NOT_YET', 'VISIBLE'])
    expect(await both('11-13T09:00')).toEqual(['OPEN', 'VISIBLE'])
    const second = await newAttempt(s.midterm, a, { makeupId, startedAt: T('11-13T09:00'), endsAt: T('11-13T10:00') })
    expect(await both('11-13T09:30')).toEqual(['RUNNING', 'VISIBLE'])
    expect(await both('11-13T10:00')).toEqual(['ENDED', 'VISIBLE'])
    expect(await both('11-13T12:00')).toEqual(['VISIBLE', 'VISIBLE'])
    // Withdrawn: the earlier attempt counts again (9.4)
    expect((await ownExam(db, a, s.midterm, T('11-13T10:00')))?.lastId).toBe(second)
    await db.examMakeup.update({ where: { id: makeupId }, data: { withdrawnAt: T('11-13T10:10') } })
    expect(await ownExam(db, a, s.midterm, T('11-13T10:10'))).toMatchObject({ lastId: first, makeupId: null, state: 'VISIBLE' })
  })

  it('a running attempt beside an open makeup exam', async () => {
    const s = await school(1)
    const [a] = s.students
    await published(s)
    const runningId = await newAttempt(s.midterm, a)
    await newMakeup(s, a, at('09:20'), at('11:00'))
    expect(await ownExam(db, a, s.midterm, at('09:10'))).toMatchObject({ state: 'RUNNING', canStart: false })
    expect(await ownExam(db, a, s.midterm, at('09:20'))).toMatchObject({ state: 'RUNNING', canStart: true, runningId, hereId: null })
  })
})

describe('the list (1.1)', () => {
  it('has three groups in their order, in pages of 20', async () => {
    const s = await school(1)
    const [a] = s.students
    await published(s)
    await newAttempt(s.midterm, a)
    await publish(s.final, { startsAt: T('12-10T09:00'), endsAt: T('12-10T12:00') })
    const near = await newExam(s.offeringId)
    await publish(near, { startsAt: T('11-20T09:00'), endsAt: T('11-20T12:00') })
    const old: string[] = []
    for (let i = 0; i < 21; i++) {
      old.push(await newExam(s.offeringId))
      await publish(old[i], { publishedAt: T('09-01T08:00'), startsAt: T('10-01T09:00'), endsAt: new Date(T('10-01T11:00').getTime() + i) })
    }
    const page = async (group: 'NOW' | 'NEXT' | 'PAST', number = 1) => {
      const { items, ...rest } = await ownExamPage(db, a, group, number, at('09:30'))
      return { ...rest, ids: items.map(({ id }) => id) }
    }
    expect(await page('NOW')).toEqual({ ids: [s.midterm], total: 1, page: 1, pages: 1 })
    expect((await page('NEXT')).ids).toEqual([near, s.final])
    expect(await page('PAST')).toEqual({ ids: old.toReversed().slice(0, 20), total: 21, page: 1, pages: 2 })
    expect(await page('PAST', 2)).toEqual({ ids: [old[0]], total: 21, page: 2, pages: 2 })
    expect(await page('PAST', 9)).toEqual(await page('PAST', 2))
    expect(await ownExamPage(db, s.teacher, 'NOW', 1, at('09:30'))).toEqual({ items: [], total: 0, page: 1, pages: 1 })
  })

  it('the size of an exam counts only its questions of now', async () => {
    const s = await school(1)
    await published(s, 3)
    const [first, second] = await db.examQuestion.findMany({ where: { examId: s.midterm } })
    await db.examQuestion.update({ where: { id: first.id }, data: { points: '2.50' } })
    await db.examQuestion.update({ where: { id: second.id }, data: { state: 'REMOVED' } })
    expect(await examSize(db, s.midterm)).toEqual({ questions: 2, points: '3.5' })
    expect(await examSize(db, s.final)).toEqual({ questions: 0, points: '0' })
  })
})

describe('an open exam (10.8)', () => {
  it('is open in its period, also after the submission', async () => {
    const [s, other] = [await school(2), await school(1)]
    const [a] = s.students
    await published(s)
    const info = { examId: s.midterm, type: 'MIDTERM', name: null, subjectId: s.subjectId, endsAt: at('12:00') }
    expect(await openExams(db, a, at('08:59'))).toEqual([])
    expect(await openExams(db, a, at('09:00'))).toEqual([info])
    await submitted(await newAttempt(s.midterm, a), at('09:10'))
    expect(await openExams(db, a, at('11:59'), s.subjectId)).toEqual([info])
    expect(await openExams(db, a, at('11:59'), other.subjectId)).toEqual([])
    expect(await openExams(db, other.students[0], at('09:30'), s.subjectId)).toEqual([])
    expect(await openExams(db, a, at('12:00'))).toEqual([])
  })

  it('also a demo exam, with its name, and the latest end first', async () => {
    const s = await school(1)
    await published(s)
    const demo = await newExam(s.offeringId, { name: 'تجريبي' })
    await publish(demo, { endsAt: at('12:30') })
    const found = await openExams(db, s.students[0], at('09:30'), s.subjectId)
    expect(found.map(({ examId, name }) => [examId, name])).toEqual([[demo, 'تجريبي'], [s.midterm, null]])
    expect(await openExams(db, s.students[0], at('12:30'))).toEqual([]) // Released at its end
  })

  it('has the later end of a running attempt and a makeup exam, and after the release only these', async () => {
    const s = await school(2)
    const [a, b] = s.students
    await published(s)
    await newAttempt(s.midterm, a)
    await newMakeup(s, a, at('09:20'), at('09:40'))
    expect(await openExams(db, a, at('09:10'))).toMatchObject([{ endsAt: at('10:00') }])
    expect(await openExams(db, a, at('09:30'))).toMatchObject([{ endsAt: at('10:00') }])
    await newMakeup(s, b, T('11-13T09:00'), T('11-13T12:00'))
    await db.exam.update({ where: { id: s.midterm }, data: { releasedAt: RELEASED, endsAt: T('11-14T12:00') } })
    expect(await openExams(db, b, T('11-13T09:00'))).toMatchObject([{ endsAt: T('11-13T12:00') }])
    expect(await openExams(db, a, T('11-13T09:00'))).toEqual([])
  })

  it('is a cancelled exam only while an attempt is running in it, because a restore would let the student go on', async () => {
    const s = await school(3)
    const [runs, done, never] = s.students
    await published(s)
    await newAttempt(s.midterm, runs)
    await submitted(await newAttempt(s.midterm, done), at('09:10'))
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: at('09:20') } })
    const open = (id: string, time: string, subjectId?: string) => openExams(db, id, at(time), subjectId)

    // The end of the attempt, not of the period: nobody can start a cancelled exam
    expect(await open(runs, '09:59', s.subjectId)).toMatchObject([{ examId: s.midterm, endsAt: at('10:00') }])
    expect(await open(runs, '10:00')).toEqual([])
    for (const id of [done, never]) expect(await open(id, '09:30')).toEqual([])
    await newMakeup(s, never, at('09:00'), at('12:00'))
    expect(await open(never, '09:30')).toEqual([])
    // Everywhere else it stays hidden (14.3)
    expect(await stateOf(s.midterm, runs, at('09:30'))).toBe('none')
    expect(await runningExams(db, runs, at('09:30'))).toEqual([])
    expect((await ownExamPage(db, runs, 'NOW', 1, at('09:30'))).items).toEqual([])
  })

  it('is not open while it is only waiting for a decision about a makeup exam', async () => {
    const s = await school(1)
    await published(s)
    await newRequest(s, s.students[0])
    expect(await openExams(db, s.students[0], at('13:00'))).toEqual([])
  })
})
