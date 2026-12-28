import { beforeAll, describe, expect, it } from 'vitest'
import { toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import {
  answerVersions, countReady, findAnswers, findReady, findReadyClasses, gradeKey, isMidtermOrFinal, lastGradeChanges, readyChoices,
  type ReadyFilter,
} from '@/lib/db/queries/ready-results'
import { withdrawMakeup } from '@/lib/exams'
import { insist, klass, member, saved, user } from '../academics/world'
import { content, newQuestion, newVersion, putIn } from '../exams/world'
import { asAdmin, gradeExam, gradeSchool, newMakeup, NOW, sit, type School } from '../grades/world'

const ALL = { skip: 0, take: 100 }
const ready = async (filter: ReadyFilter, now = NOW) => (await findReady(db, filter, now, ALL)).map((exam) => exam.id)
const subjectOf = async (offeringId: string) => (await db.offering.findUniqueOrThrow({ where: { id: offeringId } })).subjectId

describe('ready exams', () => {
  it('come in the order of their end, the latest first, in pages', async () => {
    const s = await gradeSchool(0, ['a@1', 'b@2'])
    const { 'a@1': a, 'b@2': b } = s.exams
    const own = { classId: s.c.id }
    const all = [b.final, b.midterm, a.final, a.midterm]
    expect(await ready(own)).toEqual(all)
    expect(await countReady(db, own, NOW)).toBe(4)
    expect((await findReady(db, own, NOW, { skip: 1, take: 2 })).map((exam) => exam.id)).toEqual(all.slice(1, 3))
    const [found] = await findReady(db, {}, NOW, { examIds: [a.midterm] })
    expect(found).toMatchObject({
      id: a.midterm, type: 'MIDTERM', offeringId: s.c.o['a@1'], semester: 'FIRST', startDate: '2026-09-01', endDate: '2027-06-30',
      shuffled: false, correctedAt: null, openMakeups: 0,
    })
    // One day after the end, for requests of makeup exams (QE 12.1)
    expect(found.releasedAt).toEqual(new Date('2026-11-11T12:00:00Z'))
    expect(await findReady(db, {}, NOW, { examIds: [] })).toEqual([])
  })

  it('appear at the moment of their release, not before', async () => {
    const s = await gradeSchool(0)
    const own = { classId: s.c.id }
    const { midterm } = s.exams['a@1']
    expect(await ready(own, new Date('2026-11-11T11:59:59.999Z'))).toEqual([])
    expect(await ready(own, new Date('2026-11-11T12:00:00Z'))).toEqual([midterm])
    await db.exam.update({ where: { id: midterm }, data: { shuffleOptions: true } })
    expect((await findReady(db, own, NOW, { examIds: [midterm] }))[0].shuffled).toBe(true)
  })

  const HOUR = 3_600_000
  const from = (hours: number) => new Date(NOW.getTime() + hours * HOUR)
  type Case = [name: string, change: (examId: string, s: School) => Promise<unknown>]
  it.each<Case>([
    ['a draft', (id) => db.exam.update({ where: { id }, data: { publishedAt: null } })],
    ['a cancelled exam', (id) => db.exam.update({ where: { id }, data: { cancelledAt: NOW, releasedAt: from(-48) } })],
    ['a planned exam', (id) => db.exam.update({ where: { id }, data: { startsAt: from(1), endsAt: from(3) } })],
    ['a running exam', (id) => db.exam.update({ where: { id }, data: { startsAt: from(-1), endsAt: from(1) } })],
    ['an exam that ended today', (id) => db.exam.update({ where: { id }, data: { startsAt: from(-3), endsAt: from(-1) } })],
    ['an exam that waits for a makeup exam', async (id, s) =>
      newMakeup(s, s.students[0].id, id, from(-1).toISOString(), from(1).toISOString())],
    ['an exam that waits for a decision about a request', (id, s) =>
      db.makeupRequest.create({ data: { examId: id, studentId: s.students[0].id, reason: 'x', createdAt: from(-48) } })],
  ])('are not %s, also not in the choices or answers', async (_, change) => {
    const s = await gradeSchool(1)
    const { midterm, final } = s.exams['a@1']
    const subjectId = await subjectOf(s.c.o['a@1'])
    // The final is never ready here, so only the midterm can bring the class and the subject into the choices
    await db.exam.update({ where: { id: final }, data: { publishedAt: null } })
    const known = async () => {
      const choices = await readyChoices(db, NOW)
      return [
        await ready({ classId: s.c.id }), await ready({ subjectId }), (await findReady(db, {}, NOW, { examIds: [midterm] })).length,
        await countReady(db, { classId: s.c.id }, NOW), (await findAnswers(db, midterm, NOW)).length,
        choices.classes.some((c) => c.id === s.c.id), choices.subjects.some((x) => x.id === subjectId),
      ]
    }
    expect(await known()).toEqual([[midterm], [midterm], 1, 1, 2, true, true])
    await change(midterm, s)
    expect(await known()).toEqual([[], [], 0, 0, 0, false, false])
    expect(await isMidtermOrFinal(db, midterm)).toBe(true) // Only for the text of 6.5
  })

  it('are never additional or demo exams', async () => {
    const s = await gradeSchool(0)
    const o = { admin: s.admin, offeringId: s.c.o['a@1'] }
    const others = [await gradeExam(o, 'ADDITIONAL', '10', '2026-12-01'), await gradeExam(o, 'DEMO', '0', '2026-12-02')]
    expect(await ready({ classId: s.c.id })).toHaveLength(2)
    expect(await findReady(db, {}, NOW, { examIds: others })).toEqual([])
    for (const id of others) expect([await findAnswers(db, id, NOW), await isMidtermOrFinal(db, id)]).toEqual([[], false])
    // A subject with nothing else is not in the choices
    await db.exam.updateMany({ where: { id: { in: Object.values(s.exams['a@1']) } }, data: { publishedAt: null } })
    const subjectId = await subjectOf(o.offeringId)
    expect((await readyChoices(db, NOW)).subjects.map((x) => x.id)).not.toContain(subjectId)
  })

  it('stay ready with a makeup exam of later, and count the students who still have one', async () => {
    const s = await gradeSchool(2)
    const { midterm } = s.exams['a@1']
    await db.exam.update({ where: { id: midterm }, data: { releasedAt: new Date('2026-11-11T12:00:00Z') } })
    const count = async (now = NOW) => (await findReady(db, {}, now, { examIds: [midterm] }))[0].openMakeups
    const [end, later] = ['2027-06-21T09:00:00Z', '2027-06-22T09:00:00Z']
    for (const { id } of s.students) await newMakeup(s, id, midterm, NOW.toISOString(), end)
    expect(await count()).toBe(2)
    expect(await count(new Date(end))).toBe(0)
    // A second one of the same student, and a withdrawn one
    const makeups = await db.examMakeup.findMany({ where: { examId: midterm }, orderBy: { id: 'asc' } })
    await newMakeup(s, makeups[0].studentId, midterm, end, later)
    expect(await count()).toBe(2)
    await db.examMakeup.update({ where: { id: makeups[1].id }, data: { withdrawnAt: NOW } })
    expect(await count()).toBe(1)
  })
})

describe('the classes of a ready exam', () => {
  let s: School
  let offeringId: string
  let served: string
  beforeAll(async () => {
    s = await gradeSchool(1)
    offeringId = s.c.o['a@1']
    const key = `${s.tag}a@1`
    served = (await klass(s.yearId, 1, [key], { [key]: offeringId })).id
  })
  const classes = async () =>
    Object.fromEntries((await findReadyClasses(db, [offeringId])).map((c) => [c.id, c.serves]))

  it('are the ones that the offering serves, also without a student', async () => {
    expect(await classes()).toEqual({ [s.c.id]: true, [served]: true })
    expect(await ready({ classId: served })).toHaveLength(2)
  })

  it('are also the ones of a single student, while the student takes it', async () => {
    const other = await klass(s.yearId, 2, [])
    const { id, enrollments } = await member(await user('STUDENT'), other, [offeringId], '2026-09-01', { kind: 'SUBJECT_ONLY' })
    const both = { [s.c.id]: true, [served]: true }
    const seen = async () => [
      await classes(), (await ready({ classId: other.id })).length, (await readyChoices(db, NOW)).classes.some((c) => c.id === other.id),
    ]
    const [there, gone] = [[{ ...both, [other.id]: false }, 2, true], [both, 0, false]]
    expect(await seen()).toEqual(there)

    const { startActionId } = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const left = { endedOn: toColumn('2026-12-01'), endKind: 'LEFT' as const, endActionId: startActionId }
    const enrollment = { where: { id: enrollments[offeringId] } }
    await db.enrollment.update({ ...enrollment, data: left })
    expect(await seen()).toEqual(gone)
    await db.enrollment.update({ ...enrollment, data: { endedOn: null, endKind: null, endActionId: null } })
    expect(await seen()).toEqual(there)
    await db.classMembership.update({ where: { id }, data: { mistakeActionId: startActionId } })
    expect(await seen()).toEqual(gone)
  })

  it('are not the ones from which the subject was removed', async () => {
    await db.classSubject.updateMany({ where: { classId: served }, data: { removedAt: NOW } })
    expect(await classes()).toEqual({ [s.c.id]: true })
    expect(await ready({ classId: served })).toEqual([])
  })
})

describe('the answers', () => {
  it('are the questions that are in the exam now, in its order and with its versions', async () => {
    const s = await gradeSchool(0)
    const offeringId = s.c.o['a@1']
    const subject = { subjectId: await subjectOf(offeringId), admin: s.admin }
    const exam = s.exams['a@1'].midterm
    await db.examQuestion.updateMany({ where: { examId: exam }, data: { state: 'REMOVED' } })
    const texts = [content('أول', { correct: 3 }), content('ثان', { correct: 0 }), content('ثالث', { correct: 2 })]
    const [first, second, third] = await Promise.all(texts.map((text) => newQuestion(subject, text)))
    const rows = [await putIn(exam, second), await putIn(exam, first), await putIn(exam, third)]
    const answers = () => findAnswers(db, exam, NOW)
    const versions = async () => (await answerVersions(db, [exam])).get(exam)
    const as = ({ text, options, correct }: (typeof texts)[number]) => ({ text, options, correct })
    expect(await answers()).toEqual([as(texts[1]), as(texts[0]), as(texts[2])])

    const before = await versions()
    // The bank has a newer version, but this exam does not
    const corrected = content('ثان جديد', { correct: 1 })
    const number = await newVersion(s, second, corrected)
    expect([(await answers())[0], await versions()]).toEqual([as(texts[1]), before])
    await db.examQuestion.update({ where: { id: rows[0] }, data: { version: number } })
    expect((await answers())[0]).toEqual(as(corrected))
    const after = await versions()
    expect(after).not.toBe(before)

    await db.examQuestion.update({ where: { id: rows[1] }, data: { state: 'REMOVED' } })
    expect((await answers()).map((a) => a.text)).toEqual(['ثان جديد', 'ثالث'])
    expect(await versions()).not.toBe(after)
    await db.examQuestion.update({ where: { id: rows[1] }, data: { state: 'IN' } })
    expect(await versions()).toBe(after)
  })
})

describe('the last change of a grade', () => {
  it('is also the moment when admin withdraws a makeup exam that is over, because the old result is back', async () => {
    const s = await gradeSchool(2)
    const { midterm } = s.exams['a@1']
    const [{ id, e }, other] = s.students
    await sit(id, midterm, 20)
    const last = async (enrollment = e['a@1']) =>
      (await lastGradeChanges(db, [midterm], [enrollment])).get(gradeKey(midterm, enrollment))
    expect(await last()).toBeUndefined()
    const [start, end] = ['2027-06-01T09:00:00Z', '2027-06-01T12:00:00Z']
    const makeup = await newMakeup(s, id, midterm, start, end)
    expect(await last()).toBeUndefined() // Nothing is submitted
    await sit(id, midterm, 10, { id: makeup, at: new Date(start) })
    expect(await last()).toEqual(new Date(end))
    await saved(insist((confirmed) => withdrawMakeup(asAdmin(s.admin), { makeupId: makeup, confirmed })))
    expect(await last()).toEqual(NOW)
    // Withdrawn in the middle: its attempt never counted
    await sit(other.id, midterm, 20)
    const second = await newMakeup(s, other.id, midterm, start, end)
    await sit(other.id, midterm, 10, { id: second, at: new Date(start) })
    expect(await last(other.e['a@1'])).toEqual(new Date(end))
    await db.examMakeup.update({ where: { id: second }, data: { withdrawnAt: new Date('2027-06-01T11:00:00Z') } })
    expect(await last(other.e['a@1'])).toBeUndefined()
  })
})
