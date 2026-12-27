import { z } from 'zod'
import type { Role } from '@/generated/prisma/client'
import { subjectsByClass, taughtSubjects, type Day } from '@/lib/academics'
import { db } from '@/lib/db'
import { loadMoves, loadStudents } from '@/lib/db/queries/academic-state'
import { editionsOf, findCheckedUpload, findFile, yearStarts } from '@/lib/db/queries/books'
import { editionFor, type Edition } from './editions'

// The only place with the rules of Requirements 5 and 6: who may read which book.

/** Always the user of the session, never from an address or a form (7.7) */
export type Reader = { id: string; role: Role }

/** One subject that the user may read, in one academic year. `classId` only for students */
export type Place = { subjectId: string; yearStart: Day; classId: string | null }

/** Admin has no places, because admin may read everything */
export async function bookPlaces(user: Reader): Promise<Place[]> {
  if (user.role === 'STUDENT') return studentPlaces(user.id)
  if (user.role !== 'TEACHER') return []
  // Also from ended assignments (6.3)
  const taught = await taughtSubjects(db, user.id)
  const starts = await yearStarts(db, taught.map((offering) => offering.academicYearId))
  return taught.map(({ subjectId, academicYearId }) => ({
    subjectId, yearStart: starts.get(academicYearId)!, classId: null,
  }))
}

/** The classes of the student, also past ones, and never one that was a mistake (5.1 to 5.7) */
async function studentPlaces(studentId: string): Promise<Place[]> {
  const student = (await loadStudents(db, [studentId])).get(studentId)
  if (!student) return []
  const starts = new Map(student.memberships.map((m) => [m.class.id, m.class.year.startDate]))
  return subjectsByClass(student, await loadMoves(db, [studentId])).map(({ subjectId, classId }) => ({
    subjectId, yearStart: starts.get(classId)!, classId,
  }))
}

/**
 * Null: not allowed, or no such edition. Both look the same, so nobody can find IDs by guessing (7.5).
 * A hidden edition is returned with `hiddenAt`: the caller must then show only the message of 4.13.
 */
export async function allowedEdition(
  user: Reader,
  { id, subjectId }: { id: string; subjectId: string }
): Promise<Edition | null> {
  if (!isId(subjectId)) return null
  const editions = await editionsOf(db, [subjectId])
  const found = editions.find((edition) => edition.id === id) ?? null
  if (user.role === 'ADMIN') return found
  const places = (await bookPlaces(user)).filter((place) => place.subjectId === subjectId)
  return places.some((place) => editionFor(editions, place.yearStart)?.id === id) ? found : null
}

export type ReadableFile = { id: string; sizeBytes: number; pageCount: number; editionId: string | null }
export type FileAccess =
  | { ok: true; file: ReadableFile }
  | { ok: false; reason: 'forbidden' | 'hidden' | 'updated' }

const refused = (reason: 'forbidden' | 'hidden' | 'updated'): FileAccess => ({ ok: false, reason })

/**
 * Called for every request that returns a page or a download (7.1). The order of the reasons matters:
 * only a person who may read the book learns that it is hidden or has a new file.
 */
export async function fileAccess(user: Reader, fileId: string): Promise<FileAccess> {
  if (!isId(fileId)) return refused('forbidden')
  const found = await findFile(db, fileId)
  if (!found) {
    // Admin looks at a checked file before publishing it (2.9)
    const upload = user.role === 'ADMIN' ? await findCheckedUpload(db, fileId) : null
    return upload ? { ok: true, file: { ...upload, editionId: null } } : refused('forbidden')
  }
  const { edition: { subjectId }, ...file } = found
  if (user.role === 'ADMIN') return { ok: true, file }

  const edition = await allowedEdition(user, { id: file.editionId, subjectId })
  if (!edition) return refused('forbidden')
  if (edition.hiddenAt) return refused('hidden')
  return edition.currentFileId === file.id ? { ok: true, file } : refused('updated')
}

/** The database would throw for any other text */
const isId = (id: string) => z.uuid().safeParse(id).success
