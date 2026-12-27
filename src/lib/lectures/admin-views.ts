import { fromColumn, hebronNow, type Now } from '@/lib/academics/calendar'
import { changeInput } from '@/lib/academics/input'
import { yearName } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadRecordable } from '@/lib/db/queries/attendance'
import { loadOfferings } from '@/lib/db/queries/lectures'
import {
  allOf, countMissing, countsByEnrollment, countsByStudent, endedLectures, enrollmentLectures, findStudentEnrollment, findFilterChoices, findLectureOffering, LECTURE_STATES, lecturePage, lecturesWith,
  MISSING, savedValues, type Counts, type LectureItem,
} from '@/lib/db/queries/lecture-pages'
import { z } from 'zod'
import type { Status } from './attendance'
import { timeInput } from './input'
import { previewWeekly } from './lectures'
import { withZeros } from './views'
import { defaultPeriod, recordingRefused, type WeeklyTime } from './time'

// What only admin sees of lectures. The caller has checked that the user is an admin. Nothing here changes data.

const clock = () => hebronNow(new Date())
const isId = (id: string) => z.uuid().safeParse(id).success

// Unknown values in the address count as not given
const day = z.iso.date().refine((value) => value >= '1900' && value < '3000').catch('')
// The weekly preview shows any date, and says when nothing can be saved on it
const askedDay = z.iso.date().catch('')
const id = z.uuid().catch('')
const pageNumber = z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1)
const listQuery = z.object({
  from: day, to: day, class: id, subject: id, teacher: id, state: z.enum(LECTURE_STATES).or(z.literal('')).catch(''),
  page: pageNumber,
})

export type AdminListItem = Pick<LectureItem,
  'id' | 'subject' | 'classes' | 'teachers' | 'day' | 'start' | 'end' | 'status' | 'state' | 'outside'>
const toItem = ({ id, subject, classes, teachers, day, start, end, status, state, outside }: LectureItem): AdminListItem =>
  ({ id, subject, classes, teachers, day, start, end, status, state, outside })

/** 8.1, 8.2: today, unless the address has a period. Both dates empty: every period */
export async function getAdminLectures(query: Record<string, unknown>, now: Now = clock()) {
  const start = query.from === undefined && query.to === undefined ? { from: now.day, to: now.day } : {}
  const { page, state, ...filter } = listQuery.parse({ ...query, ...start })
  const where = lecturesWith({
    from: filter.from, to: filter.to, classId: filter.class, subjectId: filter.subject, teacherId: filter.teacher,
  })
  const found = await lecturePage(db, { where, states: state ? [state] : undefined, order: 'ASC', page }, now)
  return { filter: { ...filter, state }, items: found.items.map(toItem), page: found.page, pages: found.pages }
}

/** 8.3, 8.4: newest first. `today` marks those that the teacher can still record */
export async function getMissingLectures(query: Record<string, unknown>, now: Now = clock()) {
  const page = pageNumber.parse(query.page)
  const where = allOf([endedLectures(now)])
  const found = await lecturePage(db, { where, states: MISSING, order: 'DESC', page }, now)
  return { items: found.items.map(toItem), page: found.page, pages: found.pages, today: now.day }
}

/** The number of the lectures above, for the dashboard */
export const getMissingCount = (now: Now = clock()) => countMissing(db, now)

export async function getLectureFilterChoices() {
  const [classes, subjects, teachers] = await findFilterChoices(db)
  return {
    classes: classes.map(({ id, name, academicYear: { startDate, endDate } }) =>
      ({ id, name, year: yearName({ startDate: fromColumn(startDate), endDate: fromColumn(endDate) }) })),
    subjects,
    teachers: teachers.map(({ id, fullName }) => ({ id, name: fullName })),
  }
}

/** Null: no offering with this ID */
export async function getAdminOffering(id: string) {
  if (!isId(id)) return null
  const found = await findLectureOffering(db, id)
  if (!found) return null
  const { semester, subjectId, subject, classSubjects } = found
  return { id, semester, subjectId, subject: subject.name, classes: classSubjects.map((row) => row.class.name) }
}

/**
 * 8.5: for the offering page, newest first. `studentIds` are the students that the page shows. The caller has
 * checked that the offering exists.
 */
export async function getAdminOfferingLectures(
  offeringId: string, studentIds: string[], query: Record<string, unknown>, now: Now = clock()
) {
  const page = pageNumber.parse(query.lectures)
  const found = await lecturePage(db, { where: lecturesWith({ offeringId }), order: 'DESC', page }, now)
  const counts = await countsByStudent(db, { offeringId, studentIds, teacherId: null }, now)
  return {
    lectures: { items: found.items.map(toItem), page: found.page, pages: found.pages },
    counts: withZeros(studentIds, counts),
  }
}

export type EnrollmentTotals = {
  /** Null: everything was recorded with a class that is marked as a mistake */
  counts: Counts | null
  /** 5.7: recorded with such a class, so only admin sees it */
  mistake: Counts | null
}

/** 8.7: for the academic record, by enrollment ID. An enrollment without a started lecture is not in the result */
export async function getRecordAttendance(studentId: string, now: Now = clock()) {
  const found: Record<string, EnrollmentTotals> = {}
  for (const { enrollmentId, mistake, present, absent, notRecorded } of await countsByEnrollment(db, studentId, now)) {
    const totals = (found[enrollmentId] ??= { counts: null, mistake: null })
    totals[mistake ? 'mistake' : 'counts'] = { present, absent, notRecorded }
  }
  return found
}

/**
 * 8.7: the lectures of one enrollment from the address (?enrollment=&page=). Null: no student with this ID.
 * The enrollment of another student gives no subject and no lectures.
 */
export async function getEnrollmentAttendance(studentId: string, query: Record<string, unknown>, now: Now = clock()) {
  if (!isId(studentId)) return null
  const enrollmentId = id.parse(query.enrollment) || null
  const found = await findStudentEnrollment(db, studentId, enrollmentId)
  if (!found) return null
  const { items, page, pages } = found.offering
    ? await enrollmentLectures(db, { studentId, enrollmentId: enrollmentId!, page: pageNumber.parse(query.page) }, now)
    : { items: [], page: 1, pages: 1 }
  return {
    name: found.name,
    subject: found.offering?.subject.name ?? null,
    semester: found.offering?.semester ?? null,
    enrollmentId,
    lectures: {
      items: items.map(({ day, start, end, status, attendance, className, mistake }) =>
        ({ day, start, end, lectureStatus: status, status: attendance, className, mistake })),
      page,
      pages,
    },
  }
}

export type SavedEntry = { status: Status; savedBy: string; savedAt: Date }
export type History = { studentId: string; name: string; mistake: boolean; values: SavedEntry[] }

/** 8.6 and 5.7. Null: no lecture with this ID (8.9) */
export async function getAdminLecture(id: string, now: Now = clock()) {
  if (!isId(id)) return null
  const [lecture] = (await lecturePage(db, { where: lecturesWith({ id }), order: 'ASC', page: 1 }, now)).items
  if (!lecture) return null

  const found = await loadRecordable(db, id, true)
  // The values come by student, the last one first
  const history: History[] = []
  for (const { studentId, name, mistake, status, savedBy, savedAt } of await savedValues(db, id)) {
    if (history.at(-1)?.studentId !== studentId) history.push({ studentId, name, mistake, values: [] })
    history.at(-1)!.values.push({ status, savedBy, savedAt })
  }
  return {
    lecture,
    /** Why nothing can be recorded now (6.2). A cancelled or wrong lecture is shown without buttons */
    refused: recordingRefused(lecture, 'ADMIN', now),
    /** `other`: not registered on the day of the lecture (5.10). `shown`: on the list, also by recorded attendance */
    rows: found.map(({ studentId, name, className, status, listed, shown }) =>
      ({ id: studentId, name, className, status, other: !listed, shown })),
    history,
  }
}

// One weekly time in the address: weekday, start and end, for example 6-1000-1130. An empty time gets the message of 3.6
const weeklyTime = /^([0-6])-(\d{4})?-(\d{4})?$/
const clockOf = (digits = '') => timeInput.catch('').parse(`${digits.slice(0, 2)}:${digits.slice(2)}`)

/** 3.1 to 3.8, from the address of the page (?from=&to=&t=&t=). Reads only. Null: no offering with this ID */
export async function getWeeklyPage(offeringId: string, query: Record<string, unknown>, now: Now = clock()) {
  const offering = await getAdminOffering(offeringId)
  if (!offering) return null
  const semester = (await loadOfferings(db, [offeringId])).get(offeringId)!.semester
  const filled = defaultPeriod(semester, now.day) // 3.2
  const from = query.from === undefined ? filled.start : askedDay.parse(query.from)
  const to = query.to === undefined ? filled.end : askedDay.parse(query.to)
  const times = [query.t ?? []].flat().slice(0, 50).flatMap((value): WeeklyTime[] => {
    const found = typeof value === 'string' ? weeklyTime.exec(value) : null
    return found ? [{ weekday: Number(found[1]), start: clockOf(found[2]), end: clockOf(found[3]) }] : []
  })
  // The dates that saving refuses (createLecturesAction)
  // An empty one has its own message (3.6)
  const wrongDate = from && to && ![from, to].every((value) => changeInput.day.safeParse(value).success)
  const preview = times.length === 0 ? null
    : wrongDate ? { error: 'ui.dateInvalid' as const }
    : await previewWeekly(db, { offeringId, times, from, to }, now)
  return { offering, from, to, times, preview }
}
