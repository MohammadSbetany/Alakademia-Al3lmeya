import { hebronNow, type Now } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { loadRecordable } from '@/lib/db/queries/attendance'
import { findLectureOffering, lecturePage, lecturesWith, savedValues } from '@/lib/db/queries/lecture-pages'
import { z } from 'zod'
import type { Status } from './attendance'
import { recordingRefused } from './time'

// What only admin sees of lectures. The caller has checked that the user is an admin. Nothing here changes data.

const clock = () => hebronNow(new Date())
const isId = (id: string) => z.uuid().safeParse(id).success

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
