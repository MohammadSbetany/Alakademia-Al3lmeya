import type { AuditAction } from '@/lib/audit'
import { recordAuditLog } from '@/lib/audit'
import { fail, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { classesWithSubject, editionsOf, findFile, lockReadyUpload } from '@/lib/db/queries/books'
import { bookVersion, editionFor, type Edition } from './editions'

export const UPLOAD_LIFETIME_MS = 24 * 60 * 60 * 1000

/** What a publish does with the uploaded file */
export type Target =
  | { kind: 'first' }
  | { kind: 'replace'; editionId: string }
  | { kind: 'edition'; startYearId: string }

type Base = { subjectId: string; version: string }
const stale = fail('academics.staleData')

/** Loads the editions and compares them with what admin saw (13.6) */
async function loadBook(c: Change, { subjectId, version }: Base): Promise<Edition[] | null> {
  const editions = await editionsOf(c.tx, [subjectId])
  return bookVersion(editions) === version ? editions : null
}

const fileFacts = (f: { id: string; originalName: string; sizeBytes: number; pageCount: number }) =>
  ({ id: f.id, name: f.originalName, sizeBytes: f.sizeBytes, pageCount: f.pageCount })

const audit = (c: Change, action: AuditAction, subjectId: string, editionId: string, old: object | null, now: object) =>
  recordAuditLog(c.tx, c.actorId, action, { subjectId, editionId, old, new: { ...now } }, c.ipAddress)

export function publishUpload(
  ctx: ChangeContext, input: Base & { uploadId: string; target: Target; title: string | null }
): Promise<Outcome<{ fileId: string }>> {
  return runChange(ctx, async (c) => {
    const { uploadId, subjectId, target, title } = input
    const saved = { success: true as const, data: { fileId: uploadId } }
    // The same request a second time (13.5)
    if ((await findFile(c.tx, uploadId))?.edition.subjectId === subjectId) return saved

    const editions = await loadBook(c, input)
    const upload = await lockReadyUpload(c.tx, uploadId, new Date(c.now.getTime() - UPLOAD_LIFETIME_MS))
    if (!editions || upload?.subjectId !== subjectId) return stale

    const { id, originalName, sizeBytes, pageCount, contentHash, uploadedById, createdAt } = upload
    const file = { id, originalName, sizeBytes, pageCount: pageCount!, contentHash: contentHash!, uploadedById, uploadedAt: createdAt }

    if (target.kind === 'replace') {
      const edition = editions.find((e) => e.id === target.editionId)
      if (!edition) return stale
      const old = await findFile(c.tx, edition.currentFileId)
      if (old!.contentHash === contentHash) return fail('books.sameFile')
      await c.tx.bookFile.create({ data: { ...file, editionId: edition.id } })
      await c.tx.bookEdition.update({ where: { id: edition.id }, data: { currentFileId: id } })
      await audit(c, 'book_file_replaced', subjectId, edition.id, fileFacts(old!), fileFacts(file))
    } else {
      const first = target.kind === 'first'
      if (first !== (editions.length === 0)) return stale
      const startYearId = first ? null : target.startYearId
      if (!first && editions.some((e) => e.startYear?.id === startYearId)) return fail('books.yearTaken', 'startYearId')
      const edition = await c.tx.bookEdition.create({ data: { subjectId, startYearId, title, currentFileId: id } })
      await c.tx.bookFile.create({ data: { ...file, editionId: edition.id } })
      await audit(c, first ? 'book_published' : 'book_edition_added', subjectId, edition.id, null, { ...fileFacts(file), startYearId, title })
    }
    await c.tx.bookUpload.delete({ where: { id } }) // The parts go with it. The stored files stay
    return saved
  })
}

export function restoreFile(ctx: ChangeContext, input: Base & { fileId: string }): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const file = await findFile(c.tx, input.fileId)
    const editions = await loadBook(c, input)
    const edition = editions?.find((e) => e.id === file?.editionId)
    if (!file || !edition) return stale
    if (edition.currentFileId !== file.id) {
      const old = await findFile(c.tx, edition.currentFileId)
      await c.tx.bookEdition.update({ where: { id: edition.id }, data: { currentFileId: file.id } })
      await audit(c, 'book_file_restored', input.subjectId, edition.id, fileFacts(old!), fileFacts(file))
    }
    return { success: true, data: null }
  })
}

/** The first edition has no start year, so only its title can change */
export function updateEdition(
  ctx: ChangeContext, input: Base & { editionId: string; title: string | null; startYearId: string | null }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const { title, startYearId } = input
    const editions = await loadBook(c, input)
    const edition = editions?.find((e) => e.id === input.editionId)
    if (!editions || !edition || (edition.startYear === null) !== (startYearId === null)) return stale
    if (editions.some((e) => e.id !== edition.id && e.startYear !== null && e.startYear.id === startYearId)) {
      return fail('books.yearTaken', 'startYearId')
    }
    const old = { title: edition.title, startYearId: edition.startYear?.id ?? null }
    if (old.title !== title || old.startYearId !== startYearId) {
      await c.tx.bookEdition.update({ where: { id: edition.id }, data: { title, startYearId } })
      await audit(c, 'book_edition_updated', input.subjectId, edition.id, old, { title, startYearId })
    }
    return { success: true, data: null }
  })
}

export function setEditionHidden(
  ctx: ChangeContext, input: Base & { editionId: string; hidden: boolean }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const edition = (await loadBook(c, input))?.find((e) => e.id === input.editionId)
    if (!edition) return stale
    if ((edition.hiddenAt !== null) !== input.hidden) {
      await c.tx.bookEdition.update({ where: { id: edition.id }, data: { hiddenAt: input.hidden ? c.now : null } })
      await audit(c, input.hidden ? 'book_edition_hidden' : 'book_edition_shown', input.subjectId, edition.id,
        { hidden: !input.hidden }, { hidden: input.hidden })
    }
    return { success: true, data: null }
  })
}

type Preview =
  | { kind: 'replace'; editionId: string }
  | { kind: 'edition'; startYear: NonNullable<Edition['startYear']> }
  | { kind: 'move'; editionId: string; startYear: NonNullable<Edition['startYear']> }

/** The classes whose book will change (4.7). Reads only */
export async function changedClasses(tx: Change['tx'], subjectId: string, change: Preview) {
  const editions = await editionsOf(tx, [subjectId])
  const after = change.kind === 'edition' ? [...editions, { id: 'new', startYear: change.startYear }]
    : change.kind === 'move' ? editions.map((e) => (e.id === change.editionId ? { ...e, startYear: change.startYear } : e))
    : editions
  return (await classesWithSubject(tx, subjectId)).filter((c) => {
    const now = editionFor(editions, c.yearStart)?.id
    return change.kind === 'replace' ? now === change.editionId : now !== editionFor(after, c.yearStart)?.id
  })
}
