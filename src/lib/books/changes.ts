import { randomUUID } from 'node:crypto'
import { DONE, fail, recordChange, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import type { AuditAction } from '@/lib/audit'
import { db } from '@/lib/db'
import {
  addEdition, addFile, changeEdition, classesWithSubject, deletePublishedUpload, editionsOf, findFullFile, findUpload, lockReadyUpload,
  yearStarts,
} from '@/lib/db/queries/books'
import { bookStorage } from '@/lib/storage'
import { bookVersion, editionFor, type Edition } from './editions'
import { originalKey } from './keys'
import { UPLOAD_LIFETIME_MS } from './uploads'

// Every change of a published book. Only admin may call these. They change nothing in the storage: the
// files of an upload are already at their final place, and nothing is ever deleted (4.10).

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

/** The start of a new edition. Not possible when another edition starts in this year (4.6) */
async function freeYear(tx: Change['tx'], editions: Edition[], yearId: string) {
  if (editions.some(({ startYear }) => startYear?.id === yearId)) return fail('books.yearTaken', 'startYearId')
  const startDate = (await yearStarts(tx, [yearId])).get(yearId)
  return startDate === undefined ? stale : { startDate }
}

/** A file that is lost or cut would be an error for every reader. Runs before the transaction, because storage can be slow */
const isStored = async ({ id, sizeBytes }: { id: string; sizeBytes: number }) =>
  (await bookStorage().size(originalKey(id))) === sizeBytes

type FileFacts = { id: string; originalName: string; sizeBytes: number; pageCount: number }
type Values = Record<string, string | number | boolean | null>

const fileValues = ({ id, originalName, sizeBytes, pageCount }: FileFacts): Values =>
  ({ id, name: originalName, sizeBytes, pageCount })

const record = (
  c: Change, action: AuditAction, subjectId: string, editionId: string, change: { old: Values | null; new: Values }
) => recordChange(c, [{ action, details: { subjectId, editionId, ...change } }])

export async function publishUpload(
  ctx: ChangeContext,
  input: Base & { uploadId: string; target: Target }
): Promise<Outcome<{ fileId: string }>> {
  const upload = await findUpload(db, input.uploadId)
  if (upload?.subjectId === input.subjectId && upload.contentHash !== null && !(await isStored(upload))) {
    // An upload that was cancelled meanwhile has no file either
    return (await findUpload(db, upload.id)) ? fail('books.damaged') : stale
  }
  return runChange(ctx, async (c) => {
    const { uploadId, subjectId, target } = input
    const published = { success: true as const, data: { fileId: uploadId } }
    const known = (await findFullFile(c.tx, uploadId))?.edition
    if (known?.subjectId === subjectId) {
      // The same request a second time (13.5), or another admin published this file in another way (13.6)
      const same = target.kind === 'replace'
        ? known.id === target.editionId
        : known.startYearId === (target.kind === 'first' ? null : target.startYearId)
      return same ? published : stale
    }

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
      const year = startYearId === null ? null : await freeYear(c.tx, editions, startYearId)
      if (year && 'error' in year) return year
      const { title } = target
      const id = randomUUID()
      await addEdition(c.tx, { id, subjectId, startYearId, title }, file)
      await record(c, isFirst ? 'book_published' : 'book_edition_added', subjectId, id, {
        old: null, new: { ...fileValues(file), startYearId, title },
      })
    }
    await deletePublishedUpload(c.tx, uploadId)
    return published
  })
}

/** An older file of an edition becomes its current file again (4.11) */
export async function restoreFile(ctx: ChangeContext, input: Base & { fileId: string }): Promise<Outcome<null>> {
  const older = await findFullFile(db, input.fileId)
  if (older?.edition.subjectId === input.subjectId && !(await isStored(older))) return fail('books.damaged')
  return runChange(ctx, async (c) => {
    const file = await findFullFile(c.tx, input.fileId)
    const edition = (await loadBook(c, input))?.find(({ id }) => id === file?.editionId)
    const old = edition && (await findFullFile(c.tx, edition.currentFileId))
    if (!file || !old) return stale
    if (old.id === file.id) return DONE
    await changeEdition(c.tx, edition.id, { currentFileId: file.id })
    await record(c, 'book_file_restored', input.subjectId, edition.id, { old: fileValues(old), new: fileValues(file) })
    return DONE
  })
}

/** The first edition has no start year and cannot get one, so only its title can change */
export function updateEdition(
  ctx: ChangeContext,
  input: Base & { editionId: string; title: string | null; startYearId: string | null }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const { title, startYearId } = input
    const editions = await loadBook(c, input)
    const edition = editions?.find(({ id }) => id === input.editionId)
    if (!editions || !edition) return stale
    const old = { title: edition.title, startYearId: edition.startYear?.id ?? null }
    if ((old.startYearId === null) !== (startYearId === null)) return stale
    if (old.title === title && old.startYearId === startYearId) return DONE
    if (startYearId !== null && startYearId !== old.startYearId) {
      const year = await freeYear(c.tx, editions, startYearId)
      if ('error' in year) return year
    }
    await changeEdition(c.tx, edition.id, { title, startYearId })
    await record(c, 'book_edition_updated', input.subjectId, edition.id, {
      old, new: { title, startYearId },
    })
    return DONE
  })
}

export function setEditionHidden(
  ctx: ChangeContext,
  input: Base & { editionId: string; hidden: boolean }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const { hidden } = input
    const edition = (await loadBook(c, input))?.find(({ id }) => id === input.editionId)
    if (!edition) return stale
    if ((edition.hiddenAt !== null) === hidden) return DONE
    await changeEdition(c.tx, edition.id, { hiddenAt: hidden ? c.now : null })
    const action = hidden ? 'book_edition_hidden' : 'book_edition_shown'
    await record(c, action, input.subjectId, edition.id, { old: { hidden: !hidden }, new: { hidden } })
    return DONE
  })
}

/** A change that admin thinks about: a new file, a new edition, or another start year */
export type PlannedChange =
  | { kind: 'replace'; editionId: string }
  | { kind: 'edition'; startYearId: string }
  | { kind: 'move'; editionId: string; startYearId: string }
export type ChangedClass = Awaited<ReturnType<typeof classesWithSubject>>[number]

/** The classes whose book would change, for the confirmation dialog (4.7). Reads only */
export async function changedClasses(subjectId: string, change: PlannedChange): Promise<Outcome<ChangedClass[]>> {
  const editions = await editionsOf(db, [subjectId])
  const edition = change.kind === 'edition' ? null : editions.find(({ id }) => id === change.editionId)
  if (edition === undefined || editions.length === 0) return stale
  const classes = await classesWithSubject(db, subjectId)
  const now = (c: ChangedClass) => editionFor(editions, c.yearStart)?.id
  if (change.kind === 'replace') return { success: true, data: classes.filter((c) => now(c) === change.editionId) }

  if (edition && edition.startYear === null) return stale // The first edition cannot move
  const others = editions.filter((other) => other !== edition)
  const startYear = await freeYear(db, others, change.startYearId)
  if ('error' in startYear) return startYear
  const after = [...others, { id: edition?.id ?? 'new', startYear }]
  return { success: true, data: classes.filter((c) => now(c) !== editionFor(after, c.yearStart)?.id) }
}
