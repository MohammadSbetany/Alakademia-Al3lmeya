import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addClassSubject, assignTeacher, createAcademicYear, createClass, createSubject, getStudentClasses, getStudentRecord,
  getWaitingPage, hebronDay, teachesStudent, type ChangeContext,
} from '@/lib/academics'
import { myBooks } from '@/lib/books'
import { db } from '@/lib/db'
import { getMissingLectures, getStudentAttendance } from '@/lib/lectures'
import { MORE_STUDENTS, seedPeople } from '../../scripts/dev-seed/people'
import { seedAll } from '../../scripts/dev-seed/index'
import { addDays, done } from '../../scripts/dev-seed/tools'
import { recreateDatabase, templateDatabase, testDatabase } from './setup/test-db'

// What the development seed makes, on different days. seed-dev.test.ts runs the command itself

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  await db.$disconnect()
  await recreateDatabase(testDatabase().url, templateDatabase().url)
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => vi.useRealTimers())

const seed = async (now: Date) => {
  // The upload of the book reads the clock of the computer. Only the date is changed, no timer
  vi.useFakeTimers({ now, toFake: ['Date'] })
  const world = await seedAll(now)
  expect(world.skipped).toEqual([])
  return world
}
const daysAfter = (now: Date, days: number) => new Date(now.getTime() + days * 86_400_000)

/** Every row of every table, so nothing can change without being seen */
async function everything(): Promise<Record<string, string>> {
  const tables = await db.$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`
  const found: Record<string, string> = {}
  for (const { name } of tables) {
    // query_to_xml() takes the name as a value, so no SQL is put together here
    const [row] = await db.$queryRaw<{ content: string }[]>`
      SELECT md5(query_to_xml(format('SELECT * FROM %I t ORDER BY t::text', ${name}::text), true, false, '')::text) AS content`
    found[name] = row.content
  }
  return found
}

/** The seed of spec 3, as it is in the database of the project owner: one class with two subjects, and nobody in it */
async function oldSeed(now: Date): Promise<void> {
  const people = await seedPeople()
  const ctx: ChangeContext = { actor: people.admin, ipAddress: null, clock: () => now }
  const { id: academicYearId } = await done(() => createAcademicYear(ctx, {
    startDate: '2026-09-01', semester1Start: '2026-09-01', semester1End: '2027-01-15',
    semester2Start: '2027-02-01', semester2End: '2027-06-30', endDate: '2027-06-30',
  }))
  const values = { name: 'صف تجريبي', academicYearId, studyYear: 1 as const, subjects: [], confirmed: [] }
  const { id: classId } = await done(() => createClass(ctx, values))
  for (const name of ['الفقه (تجريبي)', 'التفسير (تجريبي)']) {
    const { id: subjectId } = await done(() => createSubject(ctx, { name }))
    const link = { classId, studentIds: [], subjectId, semester: 'FIRST' as const, offeringId: null }
    await done((confirmed) => addClassSubject(ctx, { ...link, confirmed }))
    const { offeringId } = await db.classSubject.findFirstOrThrow({ where: { classId, subjectId } })
    const teacher = { offeringId, teacherId: people.teacher.id, startedOn: hebronDay(now) }
    await done((confirmed) => assignTeacher(ctx, { ...teacher, confirmed }))
  }
}

const NOW = new Date('2026-12-27T11:20:00Z')
const DAYS: [string, Date][] = [
  ['in the first semester', NOW],
  ['on the second day of the academic year', new Date('2026-09-02T07:00:00Z')],
  ['between the semesters', new Date('2027-01-24T15:00:00Z')],
  ['at the start of the second semester', new Date('2027-02-03T10:00:00Z')],
  ['five minutes after midnight in Hebron', new Date('2027-04-14T21:05:00Z')],
  ['five minutes before midnight in Hebron', new Date('2027-04-14T20:55:00Z')],
  ['in the summer', new Date('2027-07-20T10:00:00Z')],
  ['on the last day of the summer', new Date('2027-08-31T20:30:00Z')],
]

describe('the data of the development seed', { timeout: 120_000 }, () => {
  it.each(DAYS)('works %s, and a run on a later day changes nothing', async (_, now) => {
    await seed(now)
    const before = await everything()
    for (const days of [1, 300]) {
      await seed(daysAfter(now, days))
      expect(await everything(), `${days} days later`).toEqual(before)
    }
  })

  it.each([
    ['on the same day', NOW],
    ['in the second semester', new Date('2027-03-10T10:00:00Z')],
    ['when its academic year has ended', new Date('2027-07-20T10:00:00Z')],
  ])('adds the new data to a database with the older seed, %s', async (_, now) => {
    await oldSeed(NOW)
    const world = await seed(now)
    expect(await db.class.count({ where: { name: 'صف تجريبي' } })).toBe(1)
    expect(await db.subject.count({ where: { name: 'الفقه (تجريبي)' } })).toBe(1)
    expect((await getWaitingPage({})).students).toHaveLength(2)
    if (now < new Date('2027-06-30')) {
      const { semester } = await db.offering.findUniqueOrThrow({ where: { id: world.fiqh.offeringId } })
      expect(semester).toBe(now === NOW ? 'FIRST' : 'SECOND')
    }
    const before = await everything()
    await seed(daysAfter(now, 1))
    expect(await everything()).toEqual(before)
  })

  it('has two years, classes of two study years, a shared offering, and students in every situation', async () => {
    const { people, fiqh, tafsir } = await seed(NOW)
    expect(await db.academicYear.count()).toBe(2)
    expect((await db.class.groupBy({ by: ['studyYear'], _count: true })).length).toBe(2)
    expect(await db.classSubject.count({ where: { offeringId: fiqh.offeringId } })).toBe(2)
    expect(await db.classSubject.count({ where: { offeringId: tafsir.offeringId } })).toBe(1)
    expect(await teachesStudent(db, people.teacher.id, people.first.id)).toBe(true)

    const labels = async (name: keyof typeof people) =>
      (await getStudentClasses(people[name].id)).map(({ label }) => label).sort()
    expect(await labels('first')).toEqual(['CURRENT'])
    expect(await labels('left')).toEqual(['LEFT'])
    expect(await labels('transferred')).toEqual(['CURRENT', 'LEFT'])
    expect(await labels('waiting')).toEqual(['PASSED'])
    expect(await labels('repeating')).toEqual(['CURRENT', 'CURRENT', 'PASSED'])
    expect(await labels('newcomer')).toEqual([])
    const repeat = await db.enrollment.findFirstOrThrow({
      where: { studentId: people.repeating.id, countedYearSource: 'REPEAT' },
    })
    expect(repeat.countedStudyYear).toBe(1)

    const { students } = await getWaitingPage({})
    expect(students.map(({ name }) => name).sort()).toEqual(
      [MORE_STUDENTS.waiting.fullName, MORE_STUDENTS.notRecited.fullName].sort()
    )
    expect(await getStudentRecord(people.repeating.id)).toMatchObject({
      student: { name: MORE_STUDENTS.repeating.fullName },
    })
    // Made with the operations, so the audit log knows it
    for (const action of ['class_student_added', 'class_student_transferred', 'year_result_recorded', 'account_created'] as const) {
      expect(await db.auditLog.count({ where: { action } }), action).toBeGreaterThan(0)
    }
  })

  it('has lectures of the last weeks, today and the next weeks, in every state', async () => {
    const { people, today, fiqh, tafsir } = await seed(NOW)
    const lectures = await db.lecture.findMany({
      include: { attendance: true }, where: { offeringId: { in: [fiqh.offeringId, tafsir.offeringId] } },
    })
    expect(await db.lecture.count()).toBe(lectures.length)
    const days = lectures.map(({ day }) => day.toISOString().slice(0, 10))
    expect(days.filter((day) => day < today).length).toBeGreaterThanOrEqual(5)
    expect(days.filter((day) => day === today)).toHaveLength(1)
    expect(days.filter((day) => day > today).length).toBeGreaterThanOrEqual(3)
    for (const status of ['CANCELLED', 'MISTAKE']) expect(lectures.filter((l) => l.status === status)).toHaveLength(1)

    // The one of today, one where a student is missing, and one that the teacher forgot
    const missing = (await getMissingLectures({})).items.map(({ day }) => day)
    expect(missing).toEqual([today, addDays(today, -5), addDays(today, -12)])
    expect(lectures.find((l) => l.day.toISOString().startsWith(missing[2]))!.attendance).toEqual([])
    expect((await getStudentAttendance(people.first.id, {})).items).toHaveLength(2)
    const mine = lectures.flatMap((l) => l.attendance).filter((row) => row.studentId === people.first.id)
    expect(new Set(mine.map(({ status }) => status))).toEqual(new Set(['PRESENT', 'ABSENT']))
    // Recorded by the teacher on the day itself
    const [value] = await db.attendanceValue.findMany({ take: 1, orderBy: { savedAt: 'asc' } })
    expect(value).toMatchObject({ savedById: people.teacher.id, savedAt: new Date('2026-12-06T08:00:00Z') })
  })

  it('puts the first student into the class of the sample book', async () => {
    const { people } = await seed(NOW)
    const books = await myBooks({ id: people.first.id, role: 'STUDENT' })
    expect(books).toContainEqual(expect.objectContaining({ subject: 'الفقه (تجريبي)', state: 'ready', pageCount: 12 }))
  })
})
