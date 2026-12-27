import { randomUUID } from 'node:crypto'
import {
  fail, hideLongNumbers, recordChange, runChange, type Change, type ChangeContext, type Outcome,
} from '@/lib/academics/change'
import type { AuditAction } from '@/lib/audit'
import {
  addEdition, addFile, changeEdition, deletePublishedUpload, editionsOf, findFullFile, lockReadyUpload, yearStarts,
} from '@/lib/db/queries/books'
import { bookVersion, type Edition } from './editions'
import { UPLOAD_LIFETIME_MS } from './uploads'

// Every change of a published book. Only admin may call these. They never call the storage: the files of an
// upload are already at their final place, and nothing is ever deleted (4.10).

/** `version` is the bookVersion() that admin saw */
type Base = { subjectId: string; version: string }

/** What publishing does with the uploaded file. A title of null is the standard title */
export type Target =
  | { kind: 'first'; title: string | null }
  | { kind: 'replace'; editionId: string }
  | { kind: 'edition'; startYearId: string; title: string | null }

const stale = fail('academics.staleData')

/** Null: another admin changed the book since the page was opened (13.6) */
async function loadBook({ tx }: Change, { subjectId, version }: Base): Promise<Edition[] | null> {
  const editions = await editionsOf(tx, [subjectId])
  return bookVersion(editions) === version ? editions : null
}

type FileFacts = { id: string; originalName: string; sizeBytes: number; pageCount: number }
type Values = Record<string, string | number | boolean | null>

const fileValues = ({ id, originalName, sizeBytes, pageCount }: FileFacts): Values =>
  ({ id, name: hideLongNumbers(originalName), sizeBytes, pageCount })
const titleValue = (title: string | null) => ({ title: title && hideLongNumbers(title) })

const record = (
  c: Change, action: AuditAction, subjectId: string, editionId: string, change: { old: Values | null; new: Values }
) => recordChange(c, [{ action, details: { subjectId, editionId, ...change } }])

export function publishUpload(
  ctx: ChangeContext,
  input: Base & { uploadId: string; target: Target }
): Promise<Outcome<{ fileId: string }>> {
  return runChange(ctx, async (c) => {
    const { uploadId, subjectId, target } = input
    const published = { success: true as const, data: { fileId: uploadId } }
    // The same request a second time (13.5)
    if ((await findFullFile(c.tx, uploadId))?.edition.subjectId === subjectId) return published

    const editions = await loadBook(c, input)
    if (!editions) return stale
    const upload = await lockReadyUpload(c.tx, uploadId, new Date(c.now.getTime() - UPLOAD_LIFETIME_MS))
    if (upload?.subjectId !== subjectId) return stale
    const { originalName, sizeBytes, pageCount, contentHash, uploadedById, createdAt: uploadedAt } = upload
    const file = { id: uploadId, originalName, sizeBytes, pageCount, contentHash, uploadedById, uploadedAt }

    if (target.kind === 'replace') {
      const edition = editions.find(({ id }) => id === target.editionId)
      const old = edition && (await findFullFile(c.tx, edition.currentFileId))
      if (!old) return stale
      if (old.contentHash === contentHash) return fail('books.sameFile')
      await addFile(c.tx, { ...file, editionId: edition.id })
      await changeEdition(c.tx, edition.id, { currentFileId: uploadId })
      await record(c, 'book_file_replaced', subjectId, edition.id, { old: fileValues(old), new: fileValues(file) })
    } else {
      const isFirst = target.kind === 'first'
      if (isFirst !== (editions.length === 0)) return stale
      const startYearId = isFirst ? null : target.startYearId
      if (startYearId !== null) {
        if (editions.some(({ startYear }) => startYear?.id === startYearId)) return fail('books.yearTaken', 'startYearId')
        if (!(await yearStarts(c.tx, [startYearId])).size) return stale
      }
      const { title } = target
      const id = randomUUID()
      await addEdition(c.tx, { id, subjectId, startYearId, title }, file)
      await record(c, isFirst ? 'book_published' : 'book_edition_added', subjectId, id, {
        old: null, new: { ...fileValues(file), startYearId, ...titleValue(title) },
      })
    }
    await deletePublishedUpload(c.tx, uploadId)
    return published
  })
}
