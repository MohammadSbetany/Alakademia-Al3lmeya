import type { Semester } from '@/generated/prisma/client'
import {
  addClassSubject, addStudents, assignTeacher, createAcademicYear, createClass, createSubject, endMembership,
  enrollInSubject, hebronDay, placeStudent, transferStudent,
  type ChangeContext, type Day, type StudyYear, type YearDates,
} from '@/lib/academics'
import { fromColumn } from '@/lib/academics/calendar'
import { recordRecitation, recordYearResult } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import type { People, Person } from './people'
import { addDays, as, done, earlier, later, pastMoment, seedId } from './tools'
import { DAYS_BEFORE, yearAround, yearBefore } from './years'

/** What the other parts of the seed use. The offerings are the ones of now */
export type School = {
  /** The first day of the students of now */
  begin: Day
  /** The subject with the sample book. Both classes of the first study year share its offering */
  fiqh: { subjectId: string; offeringId: string }
  /** Each of the two classes has its own offering */
  tafsir: { subjectId: string; offeringId: string; eveningOfferingId: string }
  /** The first class of the first study year, and its subject without exams */
  mainClassId: string
  hadithOfferingId: string
  /** Of the year before */
  lastYear: { hadith: string; aqida: string; sira: string }
}

const SUBJECTS = {
  fiqh: 'الفقه (تجريبي)',
  tafsir: 'التفسير (تجريبي)',
  hadith: 'الحديث (تجريبي)',
  aqida: 'العقيدة (تجريبي)',
  sira: 'السيرة (تجريبي)',
  nahw: 'النحو (تجريبي)',
}
export const CLASSES = {
  main: 'صف تجريبي',
  evening: 'صف تجريبي مسائي',
  second: 'صف تجريبي سنة ثانية',
  oldFirst: 'صف تجريبي سابق سنة أولى',
  oldSecond: 'صف تجريبي سابق سنة ثانية',
}

type Year = { id: string } & YearDates

const findClass = (name: string) =>
  db.class.findFirst({
    where: { name }, orderBy: { academicYear: { startDate: 'desc' } },
    select: { id: true, academicYearId: true },
  })

async function loadYear(id: string): Promise<Year> {
  const y = await db.academicYear.findUniqueOrThrow({ where: { id } })
  return {
    id, startDate: fromColumn(y.startDate), endDate: fromColumn(y.endDate),
    semester1Start: fromColumn(y.semester1Start), semester1End: fromColumn(y.semester1End),
    semester2Start: fromColumn(y.semester2Start), semester2End: fromColumn(y.semester2End),
  }
}

/** The year of the class of an earlier run, or else the one that runs now or comes next, or else a new one */
async function currentYear(ctx: ChangeContext, today: Day): Promise<Year> {
  const found = await findClass(CLASSES.main)
  if (found) return loadYear(found.academicYearId)
  const [last] = await db.academicYear.findMany({ orderBy: { startDate: 'desc' }, take: 1 })
  const running = await db.academicYear.findFirst({
    where: { endDate: { gte: new Date(today) } }, orderBy: { startDate: 'asc' }, select: { id: true },
  })
  if (running) return loadYear(running.id)
  const dates = yearAround(today, last && fromColumn(last.endDate))
  return loadYear((await done(() => createAcademicYear(ctx, dates))).id)
}

async function previousYear(ctx: ChangeContext, current: Year): Promise<Year> {
  const found = await db.academicYear.findFirst({
    where: { endDate: { lt: new Date(current.startDate) } }, orderBy: { startDate: 'desc' }, select: { id: true },
  })
  return loadYear(found?.id ?? (await done(() => createAcademicYear(ctx, yearBefore(current.startDate)))).id)
}

async function subject(ctx: ChangeContext, name: string): Promise<string> {
  const found = await db.subject.findUnique({ where: { name }, select: { id: true } })
  return found?.id ?? (await done(() => createSubject(ctx, { name }))).id
}

export async function klass(ctx: ChangeContext, name: string, academicYearId: string, studyYear: StudyYear): Promise<string> {
  const values = { name, academicYearId, studyYear, subjects: [] }
  return (await findClass(name))?.id ?? (await done((confirmed) => createClass(ctx, { ...values, confirmed }))).id
}

type Wanted = { classId: string; subjectId: string; semester: Semester; shared?: string; moveOn?: boolean }

/** The offering of this subject in the class. `moveOn`: one in an earlier semester is not enough */
export async function offering(
  ctx: ChangeContext,
  { classId, subjectId, semester, shared, moveOn = false }: Wanted
): Promise<string> {
  const find = () =>
    db.classSubject.findFirst({
      where: { classId, subjectId, removedAt: null }, orderBy: { semester: 'desc' },
      select: { offeringId: true, semester: true },
    })
  const found = await find()
  if (found && (found.semester >= semester || !moveOn)) return found.offeringId
  const input = { classId, studentIds: [], subjectId, semester, offeringId: shared ?? null }
  await done((confirmed) => addClassSubject(ctx, { ...input, confirmed }))
  return (await find())!.offeringId
}

async function teacher(ctx: ChangeContext, { id: teacherId }: Person, offeringIds: string[]): Promise<void> {
  const startedOn = hebronDay(ctx.clock())
  for (const offeringId of offeringIds) {
    // Also an ended assignment counts: the teacher keeps the book, and a developer may have ended it
    if (await db.teacherAssignment.findFirst({ where: { offeringId, teacherId } })) continue
    await done((confirmed) => assignTeacher(ctx, { offeringId, teacherId, startedOn, confirmed }))
  }
}

const hasClass = async ({ id }: Person) => (await db.classMembership.findFirst({ where: { studentId: id } })) !== null

/** A student whom someone has put into a class by hand stays there, and gets the subjects that are missing one by one */
export async function join(ctx: ChangeContext, student: Person, classId: string, offeringIds: string[]): Promise<void> {
  const studentId = student.id
  const had = await db.enrollment.findMany({ where: { studentId, offeringId: { in: offeringIds } } })
  const missing = offeringIds.filter((id) => !had.some((enrollment) => enrollment.offeringId === id))
  if (missing.length === 0) return
  if (!(await hasClass(student))) {
    const input = { classId, studentIds: [studentId], offeringIds: missing, startedOn: hebronDay(ctx.clock()) }
    await done((confirmed) => addStudents(ctx, { ...input, confirmed }))
    return
  }
  for (const offeringId of missing) {
    const input = { studentId, classId, offeringId, countedStudyYear: 1 as const }
    await done((confirmed) => enrollInSubject(ctx, { ...input, confirmed }))
  }
}

const mainMembership = async ({ id }: Person): Promise<string> =>
  (await db.classMembership.findFirstOrThrow({
    where: { studentId: id, kind: 'MAIN' }, orderBy: { openedAt: 'desc' }, select: { id: true },
  })).id

/** Years, subjects, classes, teachers, and students in every situation */
export async function seedAcademics(now: Date, today: Day, people: People): Promise<School> {
  const at = (day: Day) => as(people.admin, pastMoment(now, day))

  // ---- The year of now ----
  const long = addDays(today, -DAYS_BEFORE)
  const year = await currentYear(at(long), today)
  const begin = earlier(year.startDate, long)
  const ctx = at(begin)
  const semester: Semester = today <= year.semester1End ? 'FIRST' : 'SECOND'
  const ids = {} as Record<keyof typeof SUBJECTS, string>
  for (const [key, name] of Object.entries(SUBJECTS)) ids[key as keyof typeof SUBJECTS] = await subject(ctx, name)

  // The older seed had only the main class, always with its subjects in the first semester
  const isFirstRun = !(await findClass(CLASSES.evening))
  const main = await klass(ctx, CLASSES.main, year.id, 1)
  const own = { classId: main, semester, moveOn: isFirstRun }
  const fiqh = await offering(ctx, { ...own, subjectId: ids.fiqh })
  const tafsir = await offering(ctx, { ...own, subjectId: ids.tafsir })
  const hadith = await offering(ctx, { ...own, subjectId: ids.hadith })
  const evening = await klass(ctx, CLASSES.evening, year.id, 1)
  await offering(ctx, { classId: evening, subjectId: ids.fiqh, semester, shared: fiqh })
  const eveningTafsir = await offering(ctx, { classId: evening, subjectId: ids.tafsir, semester })
  const second = await klass(ctx, CLASSES.second, year.id, 2)
  const sira = await offering(ctx, { classId: second, subjectId: ids.sira, semester })
  const nahw = await offering(ctx, { classId: second, subjectId: ids.nahw, semester })
  await teacher(ctx, people.teacher, [fiqh, tafsir])
  await teacher(ctx, people.otherTeacher, [hadith, eveningTafsir, sira, nahw])

  // ---- The year before, with its results ----
  const before = await previousYear(ctx, year)
  const past = at(before.startDate)
  const oldFirst = await klass(past, CLASSES.oldFirst, before.id, 1)
  const oldSecond = await klass(past, CLASSES.oldSecond, before.id, 2)
  const old = {
    first: [
      await offering(past, { classId: oldFirst, subjectId: ids.hadith, semester: 'FIRST' }),
      await offering(past, { classId: oldFirst, subjectId: ids.aqida, semester: 'SECOND' }),
    ],
    second: [
      await offering(past, { classId: oldSecond, subjectId: ids.sira, semester: 'FIRST' }),
      await offering(past, { classId: oldSecond, subjectId: ids.nahw, semester: 'SECOND' }),
    ],
  }
  await teacher(past, people.otherTeacher, [...old.first, ...old.second])
  const resultDay = earlier(addDays(before.endDate, 1), today)
  /** Passed the year before, and since then in no class */
  const passed = async (student: Person, classId: string, offeringIds: string[]) => {
    await join(past, student, classId, offeringIds)
    const memberships = [{ id: await mainMembership(student) }]
    await done((confirmed) => recordYearResult(at(resultDay), { memberships, result: 'PASSED', confirmed }))
  }

  // ---- Students. One who has a class keeps it, so a second run changes nothing ----
  const { first, second: student2, third, fourth, fifth, sixth, repeating, transferred, left, waiting, notRecited, undecided } = people
  for (const student of [first, student2, fourth, fifth, sixth]) await join(ctx, student, main, [fiqh, tafsir, hadith])
  await join(ctx, third, evening, [fiqh, eveningTafsir])

  if (!(await hasClass(repeating))) {
    await passed(repeating, oldFirst, old.first)
    const singles = [{ classId: main, offeringId: hadith }]
    const input = { membershipId: await mainMembership(repeating), classId: second, offeringIds: [sira, nahw], singles }
    await done((confirmed) => placeStudent(at(later(begin, resultDay)), { ...input, confirmed }))
  }
  if (!(await hasClass(transferred))) {
    await join(ctx, transferred, main, [fiqh, tafsir, hadith])
    const date = addDays(today, -17)
    const input = { membershipId: await mainMembership(transferred), classId: evening, offeringIds: [], date }
    await done((confirmed) => transferStudent(at(date), { ...input, confirmed }))
  }
  if (!(await hasClass(left))) {
    await join(ctx, left, main, [fiqh, tafsir, hadith])
    const endedOn = addDays(today, -9)
    const input = { membershipId: await mainMembership(left), kind: 'LEFT' as const, reason: 'سبب تجريبي', endedOn }
    await done(() => endMembership(at(endedOn), input))
  }
  if (!(await hasClass(waiting))) await passed(waiting, oldFirst, old.first)
  // No result yet: the grades part fails one of the subjects, so the decision is up to admin
  if (!(await hasClass(undecided))) await join(past, undecided, oldFirst, old.first)
  if (!(await hasClass(notRecited))) {
    await passed(notRecited, oldSecond, old.second)
    const input = { id: seedId('recitation'), studentId: notRecited.id, result: 'NOT_PASSED' as const, recitedOn: resultDay }
    await done(() => recordRecitation(at(resultDay), input))
  }

  return {
    begin,
    fiqh: { subjectId: ids.fiqh, offeringId: fiqh },
    tafsir: { subjectId: ids.tafsir, offeringId: tafsir, eveningOfferingId: eveningTafsir },
    mainClassId: main,
    hadithOfferingId: hadith,
    lastYear: { hadith: old.first[0], aqida: old.first[1], sira: old.second[0] },
  }
}
