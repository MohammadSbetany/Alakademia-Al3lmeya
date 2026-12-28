import type { Prisma } from '@/generated/prisma/client'
import type { Change } from '@/lib/academics/change'
import type { StoredContent } from '@/lib/question-bank/content'
import type { QuestionKeys } from '@/lib/question-bank/text'
import type { Known, PreviewItem } from '@/lib/question-import/preview'
import { unlessGone } from '@/lib/db/unless-gone'

// The previews and imports of Word files. Only for admin, which the caller has checked: they have the correct answers.
// No file for students or teachers may import it

type Tx = Prisma.TransactionClient

export const hasSubject = async (tx: Tx, id: string): Promise<boolean> =>
  (await tx.subject.findUnique({ where: { id }, select: { id: true } })) !== null

/** 5.11 also finds earlier versions. 5.12 compares only with what the bank has now */
export async function findKnownKeys(tx: Tx, subjectId: string, exact: string[], similar: string[]): Promise<Known> {
  const same = await tx.$queryRaw<{ key: string; hidden: boolean }[]>`
    SELECT v.exact_key AS key, bool_and(q.hidden_at IS NOT NULL) AS hidden
    FROM question_versions v JOIN questions q ON q.id = v.question_id
    WHERE q.subject_id = ${subjectId}::uuid AND v.exact_key = ANY(${exact}) GROUP BY v.exact_key`
  const alike = await tx.$queryRaw<{ key: string }[]>`
    SELECT DISTINCT similar_key AS key FROM questions
    WHERE subject_id = ${subjectId}::uuid AND similar_key = ANY(${similar})`
  return { exact: new Map(same.map(({ key, hidden }) => [key, hidden])), similar: new Set(alike.map(({ key }) => key)) }
}

type NewPreview = {
  subjectId: string; createdById: string; fileName: string; fileHash: string; createdAt: Date; items: PreviewItem[]
}

/** Null: the subject was deleted while the file was read */
export async function savePreview(tx: Tx, { items, ...data }: NewPreview): Promise<string | null> {
  const row = await unlessGone(tx.importPreview.create({
    data: { ...data, items: items as unknown as Prisma.InputJsonValue }, select: { id: true },
  }))
  return row && row.id
}

/** Only for the admin who uploaded the file. Null also for the preview of another one */
export async function findPreview(tx: Tx, id: string, adminId: string) {
  const row = await tx.importPreview.findUnique({
    where: { id, createdById: adminId },
    select: { subjectId: true, fileName: true, fileHash: true, items: true, subject: { select: { name: true } } },
  })
  return row && { ...row, items: row.items as unknown as PreviewItem[] }
}

/** The bank of a preview, or of the import that was made from it. The imported questions stay with the same admin */
export async function findPreviewPlace(tx: Tx, id: string, adminId: string): Promise<{ subjectId: string } | null> {
  const only = { where: { id, createdById: adminId }, select: { subjectId: true } }
  return (await tx.importPreview.findUnique(only)) ?? (await tx.questionImport.findUnique(only))
}

/** No error when it is gone: the cleanup can delete an old preview during its import, and the import has read it already */
export async function removePreview(tx: Tx, id: string): Promise<void> {
  await tx.importPreview.deleteMany({ where: { id } })
}

export async function removePreviewsBefore(tx: Tx, moment: Date): Promise<number> {
  return (await tx.importPreview.deleteMany({ where: { createdAt: { lt: moment } } })).count
}

export const findImport = (tx: Tx, id: string) =>
  tx.questionImport.findUnique({ where: { id }, select: { subjectId: true, count: true } })

/** 6.10: when the same file was imported into this bank for the last time */
export async function findSameFile(tx: Tx, subjectId: string, fileHash: string): Promise<Date | null> {
  const row = await tx.questionImport.findFirst({
    where: { subjectId, fileHash }, orderBy: { createdAt: 'desc' }, select: { createdAt: true },
  })
  return row?.createdAt ?? null
}

export type ImportRow = QuestionKeys & StoredContent & { id: string; number: number }

/**
 * All questions with their first version, in one statement for each table: 5,000 single ones would take longer
 * than a transaction may. The rows travel as one JSON text, which keeps each character.
 */
export async function addImport(
  { tx, now, actorId }: Change,
  data: { id: string; subjectId: string; fileName: string; fileHash: string },
  rows: ImportRow[]
): Promise<void> {
  await tx.questionImport.create({ data: { ...data, count: rows.length, createdById: actorId!, createdAt: now } })
  const json = JSON.stringify(rows)
  await tx.$executeRaw`
    INSERT INTO questions (id, subject_id, version, exact_key, similar_key, search_text, added_by_id, import_id, import_number, created_at, updated_at)
    SELECT id, ${data.subjectId}::uuid, 1, "exactKey", "similarKey", "searchText", ${actorId}::uuid, ${data.id}::uuid, number, ${now}::timestamptz, ${now}::timestamptz
    FROM jsonb_to_recordset(${json}::jsonb) AS r(id uuid, number int, "exactKey" text, "similarKey" text, "searchText" text)`
  await tx.$executeRaw`
    INSERT INTO question_versions (question_id, number, text, options, option_keys, exact_key, similar_key, saved_by_id, created_at)
    SELECT id, 1, text, options, "optionKeys", "exactKey", "similarKey", ${actorId}::uuid, ${now}::timestamptz
    FROM jsonb_to_recordset(${json}::jsonb) AS r(id uuid, text text, options text[], "optionKeys" smallint[], "exactKey" text, "similarKey" text)`
  await tx.$executeRaw`
    INSERT INTO answer_keys (question_id, number, correct_key, difficulty)
    SELECT id, 1, "correctKey", difficulty
    FROM jsonb_to_recordset(${json}::jsonb) AS r(id uuid, "correctKey" smallint, difficulty "Difficulty")`
}

/** 6.13. Returns how many were still visible */
export async function hideQuestionsOf(tx: Tx, importId: string, now: Date): Promise<number> {
  return (await tx.question.updateMany({ where: { importId, hiddenAt: null }, data: { hiddenAt: now } })).count
}

export const countImports = (tx: Tx, subjectId: string) => tx.questionImport.count({ where: { subjectId } })

/** 6.13: the imports of a bank, the latest first */
export async function findImports(tx: Tx, subjectId: string, page: { skip?: number; take?: number } = {}) {
  const rows = await tx.questionImport.findMany({
    where: { subjectId },
    select: {
      id: true, fileName: true, createdAt: true, count: true,
      createdBy: { select: { fullName: true } },
      // With the subject, or PostgreSQL counts the questions of all banks
      _count: { select: { questions: { where: { hiddenAt: null, subjectId } } } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    ...page,
  })
  return rows.map(({ createdBy, _count, ...row }) => ({ ...row, admin: createdBy.fullName, visible: _count.questions }))
}
