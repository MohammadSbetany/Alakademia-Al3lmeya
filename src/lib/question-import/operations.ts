import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { fail, recordChange, runChange, type Op, type Outcome } from '@/lib/academics/change'
import { pageNumber, pageOf as inPages } from '@/lib/academics'
import { db } from '@/lib/db'
import { findSubjectName } from '@/lib/db/queries/book-pages'
import {
  addImport, countImports, findImport, findImports, findKnownKeys, findPreview, findPreviewPlace, findSameFile,
  hideQuestionsOf, removePreview, removePreviewsBefore, savePreview,
} from '@/lib/db/queries/question-imports'
import { newKeys, store } from '@/lib/question-bank/content'
import { lockBank } from '@/lib/question-bank/locks'
import { parseQuestions } from './parse-questions'
import { chosenOf, compare, keysOf, pageOf, type PreviewView } from './preview'
import { readDocx } from './read-docx'

const MAX_IMPORT = 5_000
/** 5,000 questions of the full length have 20 million characters. Only a file made to do harm has more */
const MAX_PREVIEW_LENGTH = 25_000_000
const PREVIEW_HOURS = 23

/**
 * Reads the file and saves only a preview for this admin, never the file (6.12). The caller has checked the role
 * and the subject.
 */
export async function prepareImport(
  admin: { id: string },
  { subjectId, fileName, file }: { subjectId: string; fileName: string; file: Buffer },
  now: Date
): Promise<Outcome<{ previewId: string }>> {
  const read = await readDocx(file)
  if (!read.success) return fail(`questionImport.${read.error}`)
  const found = await parseQuestions(read.data)
  const count = found.filter((item) => item.kind === 'question').length
  if (count === 0) return fail('questionImport.noQuestions')
  if (count > MAX_IMPORT) return fail('questionImport.tooMany')

  const items = await compare(found, (exact, similar) => findKnownKeys(db, subjectId, exact, similar))
  const length = items.reduce(
    (sum, item) => sum + item.text.length + (item.kind === 'question' ? item.options.reduce((all, o) => all + o.text.length, 0) : 0),
    0
  )
  if (length > MAX_PREVIEW_LENGTH) return fail('questionImport.tooLarge')
  const fileHash = createHash('sha256').update(file).digest('hex')
  const previewId = await savePreview(db, { subjectId, createdById: admin.id, fileName, fileHash, items, createdAt: now })
  return previewId ? { success: true, data: { previewId } } : fail('academics.staleData')
}

/** 6.4 to 6.10. Null: no such preview, or one of another admin */
export async function getPreview(admin: { id: string }, id: string, view: PreviewView) {
  if (!z.uuid().safeParse(id).success) return null
  const preview = await findPreview(db, id, admin.id)
  if (!preview) return null
  const { subjectId, subject, fileName, fileHash, items } = preview
  return {
    subject: { id: subjectId, name: subject.name },
    fileName,
    importedBefore: await findSameFile(db, subjectId, fileHash),
    ...pageOf(items, view),
  }
}

/** The bank that the pages of the import are about. Null: a wrong ID */
export const getImportSubject = (subjectId: string) =>
  z.uuid().safeParse(subjectId).success ? findSubjectName(db, subjectId) : Promise.resolve(null)

/** 6.13, 13.6: one page from the address (?page=). Null: a wrong ID */
export async function getImports(subjectId: string, query: Record<string, unknown> = {}) {
  const subject = await getImportSubject(subjectId)
  if (!subject) return null
  const { rows, ...shown } = await inPages(pageNumber.parse(query.page), await countImports(db, subjectId), (skip, take) =>
    findImports(db, subjectId, { skip, take }))
  return { subject, imports: rows, ...shown }
}

/** `changed`: the numbers whose selection is not the one of the beginning, so the request stays small */
export const importQuestions: Op<{ previewId: string; changed: number[] }, { imported: number; skipped: number }> = (
  ctx,
  { previewId, changed }
) =>
  runChange(
    ctx,
    async (c) => {
      if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
      const place = await findPreviewPlace(c.tx, previewId, c.actorId!)
      if (!place) return fail('academics.staleData')
      const { subjectId } = place
      await lockBank(c, subjectId)
      // Only now, because the same request could have been faster
      const preview = await findPreview(c.tx, previewId, c.actorId!)
      if (!preview) {
        const before = await findImport(c.tx, previewId)
        return before ? { success: true, data: { imported: before.count, skipped: 0 } } : fail('academics.staleData')
      }

      const chosen = chosenOf(preview.items, changed).map((q) => ({ q, keys: keysOf(q) }))
      if (chosen.length === 0) return fail('academics.staleData') // The page has no button then
      const known = await findKnownKeys(c.tx, subjectId, chosen.map(({ keys }) => keys.exactKey), [])
      const fresh = chosen.filter(({ keys }) => !known.exact.has(keys.exactKey))
      const data = { imported: fresh.length, skipped: chosen.length - fresh.length }
      if (fresh.length === 0) return { success: true, data } // 6.9. Nothing changed, so the preview stays too

      const rows = fresh.map(({ q, keys }) => {
        const options = q.options.map((option) => option.text)
        const content = store({ text: q.text, options, correct: q.correct!, difficulty: q.difficulty }, newKeys())
        return { id: randomUUID(), number: q.number, ...keys, ...content }
      })
      const { fileName, fileHash } = preview
      await addImport(c, { id: previewId, subjectId, fileName, fileHash }, rows)
      await removePreview(c.tx, previewId)
      await recordChange(c, [
        { action: 'questions_imported', details: { subjectId, importId: previewId, count: rows.length } },
      ])
      return { success: true, data }
    },
    null
  )

/** 6.13 */
export const hideImport: Op<{ importId: string }, { hidden: number }> = (ctx, { importId }) =>
  runChange(
    ctx,
    async (c) => {
      if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
      const found = await findImport(c.tx, importId)
      if (!found) return fail('academics.staleData')
      const { subjectId } = found
      await lockBank(c, subjectId)
      const count = await hideQuestionsOf(c.tx, importId, c.now)
      if (count > 0) await recordChange(c, [{ action: 'questions_import_hidden', details: { subjectId, importId, count } }])
      return { success: true, data: { hidden: count } }
    },
    null
  )

/** 6.12: within 24 hours, because it runs at every upload and once an hour */
export const deleteOldPreviews = (now: Date): Promise<number> =>
  removePreviewsBefore(db, new Date(now.getTime() - PREVIEW_HOURS * 3_600_000))
