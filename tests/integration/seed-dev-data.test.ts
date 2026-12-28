import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addClassSubject, assignTeacher, createAcademicYear, createClass, createSubject, getStudentClasses, getStudentRecord,
  getWaitingPage, hebronDay, teachesStudent, type ChangeContext,
} from '@/lib/academics'
import { myBooks } from '@/lib/books'
import { db } from '@/lib/db'
import { studentResult } from '@/lib/db/queries/exam-results'
import { practiceList } from '@/lib/db/queries/practice-exams'
import { reportPage } from '@/lib/db/queries/question-reports'
import { adminGrades, decisionsPage, percentagesPage, releasePage, waitingResultsPage } from '@/lib/db/queries/grade-pages'
import { gradesInClass, myGrades } from '@/lib/db/queries/student-grades'
import { getAttemptList, getExamPage, getRequestCount } from '@/lib/exams'
import { endRelease } from '@/lib/grades/operations'
import { getMissingLectures, getStudentAttendance } from '@/lib/lectures'
import { getReadyResults } from '@/lib/ready-results'
import { getBanks, type Viewer } from '@/lib/question-bank'
import { MORE_STUDENTS, seedPeople } from '../../scripts/dev-seed/people'
import { seedAll } from '../../scripts/dev-seed/index'
import { madeUpQuestion } from '../../scripts/dev-seed/questions'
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
    // 9 on an empty database. In a new year, the student who changed the class does not take the subject along
    expect(await db.examAttempt.count()).toBeGreaterThanOrEqual(8)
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
    expect(new Set(mine.map(({ status }) => status))).toEqual(new Set(['PRESENT', 'LATE', 'ABSENT']))
    // Recorded by the teacher on the day itself
    const [value] = await db.attendanceValue.findMany({ take: 1, orderBy: { savedAt: 'asc' } })
    expect(value).toMatchObject({ savedById: people.teacher.id, savedAt: new Date('2026-12-06T08:00:00Z') })
  })

  it('puts the first student into the class of the sample book', async () => {
    const { people } = await seed(NOW)
    const books = await myBooks({ id: people.first.id, role: 'STUDENT' })
    expect(books).toContainEqual(expect.objectContaining({ subject: 'الفقه (تجريبي)', state: 'ready', pageCount: 12 }))
  })

  it('has 60 questions in two banks, two imports, and exams in all six states', async () => {
    const { people, tafsir } = await seed(NOW)
    const admin = people.admin as Viewer
    const banks = (await getBanks(admin)).filter(({ HARD }) => HARD > 0)
    expect(banks).toHaveLength(2)
    expect(await db.question.count()).toBe(60)
    expect(await db.question.count({ where: { hiddenAt: { not: null } } })).toBe(1)
    expect((await db.answerKey.groupBy({ by: ['difficulty'], _count: true, orderBy: { difficulty: 'asc' } })).map(({ _count }) => _count)).toEqual([20, 20, 21]) // One was corrected, so it has two versions
    expect((await db.questionImport.findMany()).map(({ count }) => count).sort()).toEqual([20, 30])
    expect(await db.importPreview.count()).toBe(0)
    expect(await db.question.count({ where: { addedById: people.teacher.id } })).toBe(10)

    const used = await db.exam.findMany({
      where: { OR: [{ publishedAt: { not: null } }, { questions: { some: {} } }] }, include: { introQuestions: true },
    })
    const pages = await Promise.all(used.map(({ id }) => getExamPage(admin, id)))
    expect(pages.map((page) => page!.state).sort()).toEqual(
      ['CANCELLED', 'DRAFT', 'ENDED', 'PUBLISHED', 'RELEASED', 'RELEASED', 'RELEASED', 'RUNNING', 'RUNNING']
    )
    expect(used.filter(({ introQuestions }) => introQuestions.length === 2)).toHaveLength(1)

    // One makeup exam, and one request that waits for admin, about its own exam of the last 24 hours
    expect(await db.examMakeup.findMany()).toMatchObject([{ studentId: people.sixth.id }])
    expect(await getRequestCount(admin)).toBe(1)
    const request = await db.makeupRequest.findFirstOrThrow({ where: { decision: null }, include: { exam: true } })
    expect(request).toMatchObject({ studentId: people.third.id, exam: { offeringId: tafsir.eveningOfferingId } })
    expect(NOW.getTime() - request.exam.endsAt!.getTime()).toBeLessThan(24 * 3_600_000)
  })

  it('has attempts of every kind, and a released exam with results', async () => {
    const { people, fiqh, tafsir } = await seed(NOW)
    const admin = people.admin as Viewer
    const midterm = async (offeringId: string) =>
      (await db.exam.findFirstOrThrow({ where: { offeringId, type: 'MIDTERM' } })).id
    const running = await midterm(fiqh.offeringId)
    const states = async (examId: string) => (await getAttemptList(admin, examId, {})).list.totals
    // The first student has not started it, so the project owner can take it
    expect(await states(running)).toMatchObject({ RUNNING: 1, SUBMITTED: 1, TIME: 0, MISSED: 0 })
    expect(await db.examAttempt.count({ where: { studentId: people.first.id, examId: running } })).toBe(0)
    const { left } = (await db.$queryRaw<{ left: number }[]>`
      SELECT extract(epoch FROM ends_at - ${NOW})::float / 3600 AS left FROM exam_attempts
      WHERE exam_id = ${running}::uuid AND student_id = ${people.second.id}::uuid`)[0]
    expect(left).toBeGreaterThan(9)
    // Both questions before the exam, from both students
    expect(await db.examIntroAnswer.count()).toBe(4)

    const released = await midterm(tafsir.offeringId)
    expect(await states(released)).toMatchObject({ RUNNING: 0, SUBMITTED: 3, TIME: 2 })
    const points = async (name: 'first' | 'second' | 'fourth' | 'fifth' | 'sixth') =>
      Number((await studentResult(db, released, people[name].id, NOW))!.points)
    expect([await points('first'), await points('second'), await points('fourth'), await points('fifth')]).toEqual([9, 10, 5, 0])
    // The makeup exam replaced the first attempt, which had two right answers
    expect(await points('sixth')).toBe(8)
    expect(await db.examAttempt.count({ where: { examId: released, studentId: people.sixth.id } })).toBe(2)
    const empty = { examId: released, studentId: people.fifth.id }
    expect(await db.examAttempt.findFirst({ where: empty, include: { answers: true } })).toMatchObject({ endKind: null, answers: [] })
  })

  it('has practice exams and reports, and one subject where practice is closed', async () => {
    const { people, fiqh, tafsir } = await seed(NOW)
    const list = await practiceList(db, people.first.id, 1, NOW)
    expect(list.submitted.items).toMatchObject([{ subjectId: tafsir.subjectId, total: 10, score: 7 }])
    expect(list.unfinished).toMatchObject([{ subjectId: tafsir.subjectId, total: 10, answered: 4 }])
    const closed = list.subjects.filter(({ exam }) => exam !== null)
    expect(closed).toMatchObject([{ id: fiqh.subjectId, exam: { type: 'MIDTERM' } }])

    const open = await reportPage(db, { closed: false }, 1)
    expect(open.items).toMatchObject([{ open: 1, reports: [{ closedAt: null }] }])
    const done = await reportPage(db, { closed: true }, 1)
    expect(done.items).toMatchObject([{ reports: [{ closedAt: new Date(NOW.getTime() - 80 * 60_000) }] }])
  })

  it('has every case of the grades, as the pages show them', async () => {
    const { people, fiqh, tafsir, hadithOfferingId, lastYear } = await seed(NOW)
    const offerings = (await releasePage(db, { ready: false, page: 1 }, NOW)).offerings
    const release = offerings.find(({ id }) => id === lastYear.sira)!
    expect(release.ready.map(({ name }) => name)).toEqual([MORE_STUDENTS.notRecited.fullName])
    expect((await releasePage(db, { ready: true, page: 1 }, NOW)).offerings.map(({ id }) => id)).toEqual([lastYear.sira])
    for (const id of [lastYear.hadith, lastYear.aqida]) {
      expect((await adminGrades(db, id, 1, NOW))!.students.map(({ row }) => row.state)).toEqual(['FINAL', 'FINAL', 'FINAL'])
    }

    expect((await percentagesPage(db, hadithOfferingId, NOW))).toMatchObject({ total: '90', isFull: false })
    expect((await percentagesPage(db, fiqh.offeringId, NOW))).toMatchObject({ isFull: true })

    const waiting = (await waitingResultsPage(db, 1, NOW)).rows
    expect(waiting.map(({ name, oldClass }) => [name, oldClass])).toEqual([[MORE_STUDENTS.fourth.fullName, false]])
    const decisions = (await decisionsPage(db, 1, NOW)).rows
    expect(decisions.map(({ name, failed }) => [name, failed.length])).toEqual([[MORE_STUDENTS.undecided.fullName, 1]])

    const subjectsOf = async (name: keyof typeof people) =>
      (await myGrades(db, people[name].id, NOW)).years.flatMap((year) => year.semesters.flatMap((s) => s.subjects))
    // A failed subject that is taken again, as a single subject. The student sees the failed grade with the newer one beside it
    const failed = (await subjectsOf('repeating')).filter(({ subject }) => subject === 'الحديث (تجريبي)')
    expect(failed).toMatchObject([{ view: { state: 'FINAL', passed: false }, newer: { view: { state: 'PARTIAL' } } }])
    const again = (await adminGrades(db, hadithOfferingId, 1, NOW))!.students
      .find(({ name }) => name === MORE_STUDENTS.repeating.fullName)!
    expect(again.row).toMatchObject({ state: 'NOT_READY', released: false })
    expect(again.row.grade).not.toBeNull()
    expect(await db.enrollment.findFirstOrThrow({
      where: { studentId: people.repeating.id, offeringId: hadithOfferingId },
    })).toMatchObject({ countedYearSource: 'REPEAT' })
    expect(await db.classMembership.count({ where: { studentId: people.repeating.id, kind: 'SUBJECT_ONLY' } })).toBe(1)

    // The evening class: the midterm is submitted and hidden, and the student does not see the activities
    const evening = (await adminGrades(db, tafsir.eveningOfferingId, 1, NOW))!.students
    const submitted = evening.find(({ name, row }) => name === MORE_STUDENTS.transferred.fullName && row.state !== 'ENDED')!
    // Submitted, and its result is not out yet, so it is no grade for anybody
    expect(await db.examAttempt.count({
      where: { studentId: people.transferred.id, exam: { offeringId: tafsir.eveningOfferingId } },
    })).toBe(1)
    expect(submitted.row.parts.find((part) => part.name === 'امتحان نصفي')).toMatchObject({ grade: null, result: null })
    expect(submitted.row.parts.filter(({ source }) => source !== null).map(({ source }) => source)).toContain('ACTIVITIES')
    const { id: eveningClass } = await db.class.findFirstOrThrow({ where: { name: 'صف تجريبي مسائي' } })
    const own = (await gradesInClass(db, people.transferred.id, eveningClass, NOW))
      .find(({ subject }) => subject === 'التفسير (تجريبي)')
    const shown = own && own.view.state !== 'MOVED' ? own.view.parts.filter(({ grade }) => grade !== null) : []
    expect(shown).toEqual([])

    const recitationOf = async (name: keyof typeof people) =>
      (await db.semesterRecitation.findMany({ where: { studentId: people[name].id } })).map(({ result }) => result)
    expect([await recitationOf('first'), await recitationOf('second')]).toEqual([['PASSED'], ['NOT_PASSED']])
    expect(await db.requiredHizb.findMany()).toMatchObject([{ studyYear: 1, semester: 'FIRST' }])
    for (const action of ['subject_grade_released', 'admin_grade_saved', 'grade_percentages_changed'] as const) {
      expect(await db.auditLog.count({ where: { action } }), action).toBeGreaterThan(0)
    }
  })

  it('has a ready midterm with two classes and a ready final that was corrected', async () => {
    await seed(NOW)
    const { id: subjectId } = await db.subject.findUniqueOrThrow({ where: { name: 'التفسير (تجريبي)' } })
    const { exams } = await getReadyResults({ subject: subjectId }, NOW)
    const two = exams.filter(({ classes }) => classes.length === 2)
    expect(two.map(({ type, correctedAt }) => [type, correctedAt !== null])).toEqual([['FINAL', true], ['MIDTERM', false]])
    for (const { classes } of two) {
      const named = classes.filter(({ message }) => message !== null)
      expect(named.map(({ name }) => name)).toEqual(['صف تجريبي سنة ثانية'])
      expect(named[0].message).toContain(MORE_STUDENTS.topScorer.fullName)
      expect(named[0].message).not.toContain(MORE_STUDENTS.secondYearEvening.fullName)
    }
    expect(await db.auditLog.count({ where: { action: 'exam_corrected' } })).toBe(1)
  })

  it('leaves alone the grades that admin has changed', async () => {
    const { people, lastYear, tafsir } = await seed(NOW)
    const ctx: ChangeContext = { actor: people.admin, ipAddress: null, clock: () => NOW }
    const released = await db.enrollment.findFirstOrThrow({ where: { studentId: people.waiting.id, offeringId: lastYear.hadith } })
    await done((confirmed) => endRelease(ctx, { enrollmentIds: [released.id], confirmed }))
    // A grade that admin has removed
    const activities = await db.enteredGrade.findFirstOrThrow({
      where: { offeringId: tafsir.offeringId, examId: null, enrollment: { studentId: people.first.id } },
    })
    const { id, number, savedAt, ...row } = activities
    await db.enteredGrade.create({ data: { ...row, number: number + 1, value: null, savedAt: NOW } })

    const before = await everything()
    await seed(daysAfter(NOW, 1))
    expect(await everything()).toEqual(before)
  })

  it('has questions with one right answer', () => {
    const texts = new Set<string>()
    for (let number = 1; number <= 60; number++) {
      const { text, options, correct } = madeUpQuestion(number)
      const [a, b, c] = text.split(':')[1].match(/\d+/g)!.map(Number)
      const answer = c !== undefined ? a * b - c : text.includes('+') ? a + b : a * b
      expect(options[correct]).toBe(String(answer))
      expect(new Set(options).size).toBe(4)
      texts.add(text)
    }
    expect(texts.size).toBe(60)
  })
})
