import { z } from 'zod'
import type { Semester } from '@/generated/prisma/enums'
import { hebronNow, type Day, type Now, type Slot } from '@/lib/academics/calendar'
import { yearName } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadRecordable } from '@/lib/db/queries/attendance'
import {
  allOf, countsByStudent, findTaughtStudent, fromToday, lecturePage, lecturesWith, SECTIONS, studentInOffering, studentLectures,
  taughtBy, teaches, type Counts, type LectureItem, type LectureState, type Page, type StudentLecture,
} from '@/lib/db/queries/lecture-pages'
import type { Status } from './attendance'
import { recordingRefused } from './time'

// What teachers and students get to see of lectures and attendance, and nothing else (11.10). Every object is built
// field by field here. The first argument is always the ID of the user from the session, never from the address.

export const clock = () => hebronNow(new Date())

// Unknown values in the address count as not given, and a wrong page number as the first page
export const pageNumber = z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1)
const uuid = z.uuid().optional().catch(undefined)
export const isId = (...ids: string[]) => ids.every((id) => z.uuid().safeParse(id).success)

type Query = Record<string, unknown>
export type PageOf<T> = { items: T[]; page: number; pages: number }
const pageOf = <T, U>({ items, page, pages }: Page<T>, view: (item: T) => U): PageOf<U> => ({ items: items.map(view), page, pages })

/** What a main page shows of lectures */
export type Today<T> = {
  /** Every lecture of today, also a cancelled one */
  today: T[]
  /** The nearest one that takes place, on a day without such a lecture */
  next: T | null
}

/** `items` come from fromToday(), the nearest first */
function todayOrNext<T extends Slot>(items: T[], isCancelled: (item: T) => boolean, now: Now): Today<T> {
  const today = items.filter(({ day }) => day === now.day)
  return { today, next: today.every(isCancelled) ? (items[today.length] ?? null) : null }
}

// ---- Teachers ----

export type TeacherLecture = Slot & { id: string; subject: string; semester: Semester; classes: string[]; state: LectureState }

const toTeacherLecture = ({ id, subject, semester, classes, day, start, end, state }: LectureItem): TeacherLecture =>
  ({ id, subject, semester, classes, day, start, end, state })

/** 9.1. Each part has its own pages: ?today= &next= &past= */
export async function getTeacherLectures(teacherId: string, query: Query, now: Now = clock()) {
  const { today, next, past } = z.object({ today: pageNumber, next: pageNumber, past: pageNumber }).parse(query)
  const part = async (section: keyof typeof SECTIONS, order: 'ASC' | 'DESC', page: number) =>
    pageOf(
      await lecturePage(db, { where: allOf([taughtBy(teacherId), SECTIONS[section](now.day)]), order, page }, now),
      toTeacherLecture
    )
  return {
    /** False: no open assignment, so the page shows the text of AS 19.2 */
    teaches: await teaches(db, teacherId),
    today: await part('TODAY', 'ASC', today),
    next: await part('NEXT', 'ASC', next),
    past: await part('PAST', 'DESC', past),
  }
}

/** For the main page: the same lectures as in getTeacherLectures() */
export async function getTeacherToday(teacherId: string, now: Now = clock()): Promise<Today<TeacherLecture>> {
  const where = allOf([taughtBy(teacherId), fromToday(now.day)])
  const { items } = await lecturePage(db, { where, order: 'ASC', page: 1 }, now)
  return todayOrNext(items.map(toTeacherLecture), ({ state }) => state === 'CANCELLED', now)
}

export type AttendanceRow = { id: string; name: string; className: string; status: Status }

/** Null: a wrong ID, a lecture of another offering or one that was added by mistake. Nobody can tell which (11.5) */
export async function getTeacherLecture(teacherId: string, id: string, now: Now = clock()) {
  if (!isId(id)) return null
  const where = allOf([lecturesWith({ id }), taughtBy(teacherId)])
  const [found] = (await lecturePage(db, { where, order: 'ASC', page: 1 }, now)).items
  if (!found) return null
  // Only admin sees the attendance of a cancelled lecture (4.7)
  const rows = found.state === 'CANCELLED' ? [] : await loadRecordable(db, id, false)
  return {
    lecture: toTeacherLecture(found),
    /** Why the teacher cannot record now (6.2, 6.4). Null: may record, unless the lecture is cancelled */
    refused: recordingRefused(found, 'TEACHER', now),
    rows: rows.map(({ studentId, name, className, status }): AttendanceRow => ({ id: studentId, name, className, status })),
  }
}

/**
 * 9.5: for the offering page. The lectures come newest first. `studentIds` are the students that the page shows.
 * Null: not an offering of this teacher.
 */
export async function getTeacherOfferingLectures(
  teacherId: string, offeringId: string, studentIds: string[], query: Query, now: Now = clock()
): Promise<{ lectures: PageOf<TeacherLecture>; counts: Record<string, Counts> } | null> {
  if (!isId(offeringId) || !(await teaches(db, teacherId, offeringId))) return null
  const where = allOf([lecturesWith({ offeringId }), taughtBy(teacherId)])
  const lectures = await lecturePage(db, { where, order: 'DESC', page: pageNumber.parse(query.lectures) }, now)
  const counts = await countsByStudent(db, { offeringId, studentIds, teacherId }, now)
  return { lectures: pageOf(lectures, toTeacherLecture), counts: withZeros(studentIds, counts) }
}

/** A student without a started lecture is not in the result of the query */
export function withZeros(studentIds: string[], found: (Counts & { studentId: string })[]): Record<string, Counts> {
  const known = new Map(found.map((row) => [row.studentId, row]))
  return Object.fromEntries(studentIds.map((id) => {
    const { present = 0, late = 0, absent = 0, notRecorded = 0 } = known.get(id) ?? {}
    return [id, { present, late, absent, notRecorded }]
  }))
}

/** 9.5: one student in one offering. Null: not the offering of this teacher, or not a student of it (AS 19.3) */
export async function getTeacherStudent(
  teacherId: string, offeringId: string, studentId: string, query: Query, now: Now = clock()
) {
  if (!isId(offeringId, studentId)) return null
  const ids = { teacherId, offeringId, studentId }
  const student = await findTaughtStudent(db, ids)
  if (!student) return null
  const counts = await countsByStudent(db, { teacherId, offeringId, studentIds: [studentId] }, now)
  const lectures = await studentInOffering(db, { ...ids, page: pageNumber.parse(query.page) }, now)
  const { name, className, subject, semester } = student
  return {
    name, className, subject, semester,
    counts: withZeros([studentId], counts)[studentId],
    lectures: pageOf(lectures, ({ day, start, end, attendance }) => ({ day, start, end, status: attendance })),
  }
}

// ---- Students ----

type StudentSlot = Slot & {
  cancelled: boolean
  /** Null: not recorded, or cancelled */
  status: Status
}
const toSlot = ({ day, start, end, cancelled, attendance }: StudentLecture): StudentSlot =>
  ({ day, start, end, cancelled, status: attendance })

const toSubject = ({ subject, semester, className, startDate, endDate }: StudentLecture) =>
  ({ subject, semester, className, year: yearName({ startDate, endDate }) })

export type StudentLectureView = StudentSlot & ReturnType<typeof toSubject>

/** 10.1: the lectures that have not ended. The page marks those of `today` */
export async function getStudentLectures(
  studentId: string, query: Query, now: Now = clock()
): Promise<PageOf<StudentLectureView> & { today: Day }> {
  const found = await studentLectures(db, studentId, { part: 'NEXT', page: pageNumber.parse(query.page) }, now)
  return { ...pageOf(found, (row) => ({ ...toSlot(row), ...toSubject(row) })), today: now.day }
}

/** For the main page: the same lectures as in getStudentLectures(), so one of today only until it ends */
export async function getStudentToday(studentId: string, now: Now = clock()): Promise<Today<StudentLectureView>> {
  const { items } = await studentLectures(db, studentId, { part: 'SOON', page: 1 }, now)
  return todayOrNext(items.map((row) => ({ ...toSlot(row), ...toSubject(row) })), ({ cancelled }) => cancelled, now)
}

/** One subject in one class. The totals belong to all its lectures, also those on other pages (10.4) */
export type StudentSubject = ReturnType<typeof toSubject> & { present: number; late: number; absent: number; lectures: StudentSlot[] }

const recordQuery = z.object({ page: pageNumber, class: uuid, offering: uuid })

/** 10.3: `class` and `offering` only make the own list shorter, so a foreign ID gives an empty list */
export async function getStudentAttendance(
  studentId: string, query: Query, now: Now = clock()
): Promise<PageOf<StudentSubject>> {
  const { page, class: classId, offering: offeringId } = recordQuery.parse(query)
  const found = await studentLectures(db, studentId, { part: 'ENDED', page, classId, offeringId }, now)
  const subjects: StudentSubject[] = []
  let last: StudentLecture | undefined
  for (const row of found.items) {
    // The rows of one subject in one class follow each other
    if (row.classId !== last?.classId || row.offeringId !== last.offeringId) {
      subjects.push({ ...toSubject(row), present: row.present, late: row.late, absent: row.absent, lectures: [] })
    }
    subjects.at(-1)!.lectures.push(toSlot(row))
    last = row
  }
  return { items: subjects, page: found.page, pages: found.pages }
}
