import { z } from 'zod'
import { db } from '@/lib/db'
import { findFile, findNameFacts, subjectOfEdition } from '@/lib/db/queries/books'
import { fillText, messages } from '@/lib/i18n'
import { allowedEdition, fileAccess, type Reader } from './access'
import { startPage } from './position'

// What the two reader pages give to the reader, and nothing more (design 8.1)

export type OpenBook = { fileId: string; pageCount: number; title: string }

async function titleOf(fileId: string): Promise<string> {
  const facts = await findNameFacts(db, fileId)
  if (!facts) throw new Error('The file has no name')
  return facts.title ?? fillText(messages.books.defaultTitle, { subject: facts.subject })
}

/** Null: not allowed, unknown or no ID. All three look the same (7.5) */
export async function readerBook(
  user: Reader,
  editionId: string
): Promise<'hidden' | (OpenBook & { editionId: string; startPage: number }) | null> {
  if (!z.uuid().safeParse(editionId).success) return null
  const subjectId = await subjectOfEdition(db, editionId)
  const edition = subjectId ? await allowedEdition(user, { id: editionId, subjectId }) : null
  if (!edition) return null
  // Admin reads hidden editions too (6.5)
  if (edition.hiddenAt && user.role !== 'ADMIN') return 'hidden'
  const file = await findFile(db, edition.currentFileId)
  if (!file) return null
  return {
    editionId,
    fileId: file.id,
    pageCount: file.pageCount,
    title: await titleOf(file.id),
    startPage: await startPage(user, editionId, file.pageCount),
  }
}

/** Any file, also an older one and a checked upload that is not published yet (2.9). Only for admin */
export async function fileBook(admin: Reader, fileId: string): Promise<OpenBook | null> {
  if (admin.role !== 'ADMIN') return null
  const access = await fileAccess(admin, fileId)
  if (!access.ok) return null
  return { fileId, pageCount: access.file.pageCount, title: await titleOf(fileId) }
}
