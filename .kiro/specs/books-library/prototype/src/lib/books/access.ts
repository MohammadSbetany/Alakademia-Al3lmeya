import type { Role } from '@/generated/prisma/enums'
import { subjectsByClass, taughtSubjects } from '@/lib/academics/access'
import type { Day } from '@/lib/academics/calendar'
import { loadStudents } from '@/lib/academics/state'
import { db } from '@/lib/db'
import { editionsOf, findFile, yearStarts } from '@/lib/db/queries/books'
import { editionFor, type Edition } from './editions'

type Reader = { id: string; role: Role }

/** One subject that the user may read, in one academic year. `classId` only for students */
export type Place = { subjectId: string; yearStart: Day; classId: string | null }

/** The only place with the rules of Requirements 5 and 6 */
export async function bookPlaces(user: Reader): Promise<Place[]> {
  if (user.role === 'TEACHER') {
    const taught = await taughtSubjects(db, user.id)
    const starts = await yearStarts(db, taught.map((t) => t.academicYearId))
    return taught.map((t) => ({ subjectId: t.subjectId, yearStart: starts.get(t.academicYearId)!, classId: null }))
  }
  if (user.role !== 'STUDENT') return []
  const state = (await loadStudents(db, [user.id])).get(user.id)
  if (!state) return []
  const moves = await db.enrollmentMove.findMany({
    where: { enrollment: { studentId: user.id } }, select: { enrollmentId: true, fromMembershipId: true },
  })
  const years = new Map(state.memberships.map((m) => [m.class.id, m.class.year.startDate]))
  return subjectsByClass(state, moves).map(({ classId, subjectId }) => ({ subjectId, classId, yearStart: years.get(classId)! }))
}

/** Null: not allowed, or no such edition. Both look the same (7.5). A hidden edition is returned: the caller shows 4.13 */
export async function allowedEdition(user: Reader, edition: { id: string; subjectId: string }): Promise<Edition | null> {
  const editions = await editionsOf(db, [edition.subjectId])
  const found = editions.find((e) => e.id === edition.id) ?? null
  if (user.role === 'ADMIN') return found
  const places = (await bookPlaces(user)).filter((p) => p.subjectId === edition.subjectId)
  return places.some((p) => editionFor(editions, p.yearStart)?.id === edition.id) ? found : null
}

export type ReadableFile = { id: string; sizeBytes: number; pageCount: number; editionId: string | null }
export type FileAccess = { ok: true; file: ReadableFile } | { ok: false; reason: 'forbidden' | 'hidden' | 'updated' }

/** Called for every request that returns a page or a download (7.1). Takes the user from the session, never from the address */
export async function fileAccess(user: Reader, fileId: string): Promise<FileAccess> {
  const no = (reason: 'forbidden' | 'hidden' | 'updated') => ({ ok: false as const, reason })
  const file = await findFile(db, fileId)
  if (user.role === 'ADMIN') {
    if (file) return { ok: true, file }
    // Admin looks at a checked file before publishing it (2.9)
    const upload = await db.bookUpload.findFirst({ where: { id: fileId, removedAt: null, pageCount: { not: null } } })
    if (!upload || upload.pagesReady !== upload.pageCount) return no('forbidden')
    return { ok: true, file: { id: upload.id, sizeBytes: upload.sizeBytes, pageCount: upload.pageCount!, editionId: null } }
  }
  if (!file) return no('forbidden')
  const edition = await allowedEdition(user, { id: file.editionId, subjectId: file.edition.subjectId })
  if (!edition) return no('forbidden')
  if (edition.hiddenAt) return no('hidden')
  return edition.currentFileId === file.id ? { ok: true, file } : no('updated')
}
