import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { countFollowUp, examChoices, findExams, withCurrentSemester } from '@/lib/db/queries/exam-pages'
import type { Viewer } from '@/lib/db/queries/question-bank'
import { currentSemester, examsPath, readExamsView, type ExamFilter } from '@/lib/exams'
import { klass, subject, user, year } from '../academics/world'
import { leaves } from '../exam-taking/world'
import { newExam, newMakeup, newQuestion, NOVEMBER, publish, published, putIn, school, T, type School } from './world'

const NOW = T('11-10T10:00') // While the exams of November run
const admin = (s: School): Viewer => ({ id: s.admin, role: 'ADMIN' })
const teacher = (s: School): Viewer => ({ id: s.teacher, role: 'TEACHER' })
const list = async (v: Viewer, filter: ExamFilter = {}, now = NOW, page = 1) => findExams(db, v, filter, { page, now })
const ids = async (...args: Parameters<typeof list>) => (await list(...args)).rows.map(({ id }) => id)
const assign = (offeringId: string, s: School, ended = false) => db.teacherAssignment.create({
  data: {
    offeringId, teacherId: s.teacher, startedOn: new Date('2026-09-01'), startedById: s.admin,
    ...(ended && { endedOn: new Date('2026-10-01'), endedById: s.admin }),
  },
})

let s: School
let other: School
/** An offering of 2025, where the teacher of `s` still has an open assignment */
let old: { yearId: string; classId: string; offeringId: string; exam: string }

beforeAll(async () => {
  s = await school(1)
  other = await school(0)
  const yearId = await year(2025)
  const c = await klass(yearId, 2, ['قديم@2'])
  old = { yearId, classId: c.id, offeringId: c.all[0], exam: await newExam(c.all[0], { type: 'FINAL', percentage: 40 }) }
  await assign(old.offeringId, s)
})

describe('a row (13.4)', () => {
  it('has everything that a card shows', async () => {
    const t = await school(0)
    const second = await klass((await db.class.findUniqueOrThrow({ where: { id: t.classId } })).academicYearId, 1, [])
    await db.classSubject.create({ data: { classId: second.id, offeringId: t.offeringId, subjectId: t.subjectId, semester: 'FIRST' } })
    await published(t, 2)
    await putIn(t.midterm, await newQuestion(t), { state: 'REMOVED' })
    const { rows, total } = await list(teacher(t))
    const names = async (id: string) => (await db.class.findUniqueOrThrow({ where: { id } })).name
    const shared = {
      name: null, offeringId: t.offeringId, subjectId: t.subjectId,
      subject: (await db.subject.findUniqueOrThrow({ where: { id: t.subjectId } })).name,
      classes: [await names(t.classId), second.name].sort(), semester: 'FIRST', year: '2026-2027', outside: false,
    }
    expect(total).toBe(2)
    expect(rows).toEqual([ // Without a date first
      {
        ...shared, id: t.final, type: 'FINAL', state: 'DRAFT', startsAt: null, endsAt: null, durationMinutes: null,
        questionCount: 0, missing: ['dates', 'duration', 'questions'],
      },
      { ...shared, id: t.midterm, type: 'MIDTERM', state: 'RUNNING', ...NOVEMBER, questionCount: 2, missing: [] },
    ])
  })
})

describe('outside the semester (9.4)', () => {
  // The semester is from 2026-09-01 to 2027-01-15. Hebron is 3 hours before UTC in summer, and 2 in winter
  it.each<[string, string | null, string | null, boolean]>([
    ['without dates', null, null, false],
    ['on the first and the last day', '2026-08-31T21:00:00Z', '2027-01-15T21:59:59.999Z', false],
    ['a start before the first day', '2026-08-31T20:59:59.999Z', '2026-11-10T09:00:00Z', true],
    ['an end at midnight, so with the last day', '2027-01-15T18:00:00Z', '2027-01-15T22:00:00Z', false],
    ['an end after the last day', '2026-11-10T09:00:00Z', '2027-01-15T22:01:00Z', true],
    ['only an end, at the midnight before the first day', null, '2026-08-31T21:00:00Z', true],
    ['only a start, after the last day', '2027-01-15T22:00:00Z', null, true],
  ])('%s', async (_name, startsAt, endsAt, outside) => {
    const t = await school(0)
    const id = await newExam(t.offeringId, { startsAt: startsAt && new Date(startsAt), endsAt: endsAt && new Date(endsAt) })
    expect((await list(admin(t), { subject: t.subjectId })).rows.find((row) => row.id === id)).toMatchObject({ outside })
  })
})

describe('the filters', () => {
  it('finds each state', async () => {
    const t = await school(1)
    const states = { DRAFT: t.midterm } as Record<string, string>
    const add = async (state: string, data: Parameters<typeof publish>[1]) => publish(states[state] = await newExam(t.offeringId), data)
    await add('PUBLISHED', { startsAt: T('11-11T09:00'), endsAt: T('11-11T12:00') })
    await add('RUNNING', {})
    await add('ENDED', { startsAt: T('11-08T09:00'), endsAt: T('11-08T12:00') })
    await newMakeup(t, t.students[0], T('11-12T09:00'), T('11-12T12:00'), { examId: states.ENDED })
    await add('RELEASED', { startsAt: T('11-08T09:00'), endsAt: T('11-08T12:00') })
    await add('CANCELLED', { cancelledAt: T('11-02T09:00') })
    for (const [state, id] of Object.entries(states)) {
      const { rows } = await list(teacher(t), { state: state as ExamFilter['state'] })
      expect(rows.every((row) => row.state === state)).toBe(true)
      expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([id]))
      expect(rows).toHaveLength(state === 'DRAFT' ? 2 : 1)
    }
  })

  it('finds year, semester, class, subject, type and offering, also together', async () => {
    const v = admin(s)
    const mine = [s.midterm, s.final].sort()
    expect(await ids(v, { year: old.yearId })).toEqual([old.exam])
    expect(await ids(v, { semester: 'SECOND' })).toEqual([old.exam])
    expect(await ids(v, { class: old.classId })).toEqual([old.exam])
    expect((await ids(v, { class: s.classId })).sort()).toEqual(mine)
    expect((await ids(v, { subject: s.subjectId })).sort()).toEqual(mine)
    expect((await ids(v, { offeringId: s.offeringId })).sort()).toEqual(mine)
    expect(await ids(v, { subject: s.subjectId, type: 'FINAL' })).toEqual([s.final])
    expect(await ids(v, { subject: s.subjectId, year: old.yearId })).toEqual([])
    expect(await ids(v, { subject: randomUUID() })).toEqual([])
  })

  it('reads the address, where a wrong value counts as not given', () => {
    const id = randomUUID()
    const query = { year: id, semester: 'FIRST', class: id, subject: id, type: 'DEMO', state: 'ENDED', followUp: 'yes', page: '3' }
    const view = readExamsView('admin', query)
    expect(view).toEqual({ ...query, followUp: true, page: 3 })
    expect(readExamsView('admin', Object.fromEntries(new URL(examsPath('admin', view), 'http://x').searchParams))).toEqual(view)
    expect(readExamsView('teacher', query)).toEqual({ subject: id, type: 'DEMO', state: 'ENDED', page: 3 })
    const wrong = Object.fromEntries(Object.keys(query).map((key) => [key, "' OR 1=1"]))
    expect(readExamsView('admin', wrong)).toEqual({ page: 1 })
    expect(readExamsView('admin', { ...wrong, subject: [id, id] })).toEqual({ page: 1 })
    expect(examsPath('teacher', { page: 1 })).toBe('/teacher/exams')
  })
})

describe('the current semester (13.1)', () => {
  const dates = (id: string, start: number) => ({
    id, startDate: `${start}-09-01`, endDate: `${start + 1}-06-30`, semester1Start: `${start}-09-01`, semester1End: `${start + 1}-01-15`,
    semester2Start: `${start + 1}-02-01`, semester2End: `${start + 1}-06-30`,
  })
  it.each([
    ['2026-09-01', 'b', 'FIRST'], ['2027-01-15', 'b', 'FIRST'], ['2027-02-01', 'b', 'SECOND'], // Today
    ['2027-01-16', 'b', 'SECOND'], ['2026-07-15', 'b', 'FIRST'], ['2020-01-01', 'a', 'FIRST'], // The next one
    ['2027-07-01', 'b', 'SECOND'], // The last one
  ])('on %s is the right one', (today, id, semester) => {
    expect(currentSemester([dates('b', 2026), dates('a', 2025)], today)).toEqual({ year: id, semester })
  })

  it('is used without a year and a semester, and there may be no year at all', async () => {
    expect(currentSemester([], '2026-10-01')).toBeUndefined()
    const current = await withCurrentSemester(db, { type: 'FINAL' }, NOW)
    expect(current).toMatchObject({ semester: 'FIRST', type: 'FINAL' })
    expect(await ids(admin(s), current)).toContain(s.final)
    expect(await ids(admin(s), current)).not.toContain(old.exam)
    // Already the next day in Hebron
    expect(await withCurrentSemester(db, {}, new Date('2027-01-15T22:30:00Z'))).toEqual({ year: current.year, semester: 'SECOND' })
    expect(await withCurrentSemester(db, { semester: 'SECOND' }, NOW)).toEqual({ year: current.year, semester: 'SECOND' })
    for (const own of [{ year: old.yearId }, { followUp: true }]) expect(await withCurrentSemester(db, own, NOW)).toEqual(own)
  })
})

describe('"needs follow-up" (13.2)', () => {
  it('has drafts with a percentage without a date, or with a start of at most 7 days away', async () => {
    const t = await school(0)
    const before = await countFollowUp(db, admin(t), NOW)
    const set = (id: string, startsAt: Date | null) => db.exam.update({ where: { id }, data: { startsAt, endsAt: startsAt && new Date(startsAt.getTime() + 3_600_000) } })
    const found = async () => (await ids(admin(t), { followUp: true, offeringId: t.offeringId })).sort()
    await newExam(t.offeringId) // A demo exam
    await newExam(t.offeringId, { type: 'ADDITIONAL', percentage: 10, cancelledAt: T('11-02T09:00') })
    await publish(await newExam(t.offeringId, { type: 'ADDITIONAL', percentage: 10 }))
    expect(await found()).toEqual([t.midterm, t.final].sort())
    await set(t.midterm, new Date(NOW.getTime() + 7 * 24 * 3_600_000 + 1))
    expect(await found()).toEqual([t.final])
    expect(await countFollowUp(db, admin(t), NOW)).toBe(before - 1)
    await set(t.midterm, new Date(NOW.getTime() + 7 * 24 * 3_600_000))
    expect(await found()).toEqual([t.midterm, t.final].sort())
    await set(t.midterm, T('10-01T09:00')) // It has passed
    expect(await found()).toEqual([t.midterm, t.final].sort())
    expect(await countFollowUp(db, admin(t), NOW)).toBe((await list(admin(t), { followUp: true })).total)
  })

  it('leaves out the draft of an exam on paper, once every student has a released grade', async () => {
    const t = await school(3)
    const [first, second, third] = t.students
    const found = () => ids(admin(t), { followUp: true, offeringId: t.offeringId })
    const drafts = expect.arrayContaining([t.midterm, t.final])
    const enrollment = (studentId: string) => db.enrollment.findFirstOrThrow({ where: { studentId, offeringId: t.offeringId } })
    const release = async (studentId: string) => db.gradeRelease.create({
      data: { enrollmentId: (await enrollment(studentId)).id, releasedAt: NOW, releasedById: t.admin },
    })
    const before = await countFollowUp(db, admin(t), NOW)
    expect(await found()).toEqual(drafts)
    await release(first)
    const { id: releaseId } = await release(second)
    expect(await found()).toEqual(drafts) // The third one is not released

    // Leaving early: this student never gets a final grade (grades 8.8)
    await leaves(third, '2026-10-20')
    expect(await found()).toEqual([])
    expect(await countFollowUp(db, admin(t), NOW)).toBe(before - 2)
    // Only the follow-up: the drafts stay as they are
    const shown = (await list(admin(t), { offeringId: t.offeringId })).rows
    expect(shown.map(({ id, state }) => [id, state])).toEqual(expect.arrayContaining([[t.midterm, 'DRAFT'], [t.final, 'DRAFT']]))

    await db.gradeRelease.update({ where: { id: releaseId }, data: { endedAt: NOW, endedById: t.admin } })
    expect(await found()).toEqual(drafts)
  })
})

describe('the pages (13.6)', () => {
  it('have 20 exams, each one once, and the last page after the end', async () => {
    const t = await school(0)
    for (let i = 0; i < 19; i++) await newExam(t.offeringId)
    const [first, second, late] = await Promise.all([1, 2, 9].map((page) => list(admin(t), { offeringId: t.offeringId }, NOW, page)))
    expect([first.rows.length, second.rows.length, first.pages, first.total]).toEqual([20, 1, 2, 21])
    expect(new Set([...first.rows, ...second.rows].map(({ id }) => id)).size).toBe(21)
    expect(late).toEqual(second)
    expect(await list(admin(t), { subject: randomUUID() })).toEqual({ rows: [], total: 0, page: 1, pages: 1 })
  })
})

describe('a teacher (13.3, 14.3)', () => {
  it('sees all exams of open assignments, also of past semesters, the latest first', async () => {
    const found = await ids(teacher(s))
    expect(found.toSorted()).toEqual([s.midterm, s.final, old.exam].sort())
    expect(found.at(-1)).toBe(old.exam)
  })

  it('sees nothing of others, whatever the address says', async () => {
    const foreign = [
      { offeringId: other.offeringId }, { subject: other.subjectId }, { class: other.classId }, { followUp: true, offeringId: other.offeringId },
    ]
    for (const filter of foreign) {
      expect(await list(teacher(s), filter)).toEqual({ rows: [], total: 0, page: 1, pages: 1 })
      expect((await list(admin(s), filter)).total).toBe(2)
    }
  })

  it('sees nothing after the assignment ended, or in another offering of the same subject', async () => {
    const t = await school(0)
    const { academicYearId } = await db.class.findUniqueOrThrow({ where: { id: t.classId } })
    const { id } = await db.offering.create({ data: { academicYearId, subjectId: t.subjectId, semester: 'SECOND' } })
    const exam = await newExam(id)
    expect(await ids(teacher(t))).not.toContain(exam)
    await assign(id, t, true)
    expect(await ids(teacher(t))).not.toContain(exam)
    await db.teacherAssignment.updateMany({ where: { teacherId: t.teacher }, data: { endedOn: new Date('2026-10-01'), endedById: t.admin } })
    expect(await ids(teacher(t))).toEqual([])
    expect(await ids({ id: await user('TEACHER'), role: 'TEACHER' })).toEqual([])
  })
})

describe('what the filters offer', () => {
  it('is everything for admin, and only the own subjects for a teacher', async () => {
    const all = await examChoices(db, admin(s), old.yearId)
    expect(all.years.map(({ name }) => name)).toEqual(['2026-2027', '2025-2026'])
    expect(all.classes.map(({ id }) => id)).toEqual([old.classId])
    const subjects = [s.subjectId, other.subjectId, await subject('قديم')]
    expect(all.subjects.map(({ id }) => id)).toEqual(expect.arrayContaining(subjects))
    expect((await examChoices(db, admin(s))).classes).toEqual([])
    const own = await examChoices(db, teacher(s), old.yearId)
    expect(own).toMatchObject({ years: [], classes: [] })
    expect(own.subjects.map(({ id }) => id).sort()).toEqual([subjects[0], subjects[2]].sort())
  })
})
