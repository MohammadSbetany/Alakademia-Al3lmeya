import { fromColumn, hebronNow, type Now } from '@/lib/academics/calendar'
import { yearName } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadRecordable } from '@/lib/db/queries/attendance'
import {
  allOf, countMissing, endedLectures, findFilterChoices, findLectureOffering, LECTURE_STATES, lecturePage, lecturesWith,
  MISSING, savedValues, type LectureItem,
} from '@/lib/db/queries/lecture-pages'
import { z } from 'zod'
import type { Status } from './attendance'
import { recordingRefused } from './time'

// What only admin sees of lectures. The caller has checked that the user is an admin. Nothing here changes data.

const clock = () => hebronNow(new Date())
const isId = (id: string) => z.uuid().safeParse(id).success

// Unknown values in the address count as not given
const day = z.iso.date().refine((value) => value >= '1900' && value < '3000').catch('')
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
