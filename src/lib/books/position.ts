import { fail, type Outcome } from '@/lib/academics'
import { db } from '@/lib/db'
import { findFile, findPosition, savePosition, subjectOfEdition } from '@/lib/db/queries/books'
import { allowedEdition, type Reader } from './access'

// The page where a user stopped reading (9.12). `user` is always the user of the session: nobody can ask for
// the page of another person, also not admin (9.14).

/** Saves the page only for the current file of a book that the user may read now. The last save wins */
export async function saveLastPage(
  user: Reader,
  editionId: string,
  { fileId, page }: { fileId: string; page: number }
): Promise<Outcome<null>> {
  const subjectId = await subjectOfEdition(db, editionId)
  const edition = subjectId && (await allowedEdition(user, { id: editionId, subjectId }))
  if (!edition || edition.hiddenAt) return fail('auth.actionForbidden')
  const file = edition.currentFileId === fileId ? await findFile(db, fileId) : null
  if (!file || page < 1 || page > file.pageCount) return fail('academics.staleData')
  await savePosition(db, { userId: user.id, editionId, page })
  return { success: true, data: null }
}

/** The page that the reader shows first. A new file can have fewer pages than the saved one (9.13) */
export async function startPage(user: Reader, editionId: string, pageCount: number): Promise<number> {
  return Math.min((await findPosition(db, user.id, editionId)) ?? 1, pageCount)
}
