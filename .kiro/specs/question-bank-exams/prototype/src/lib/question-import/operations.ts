import { createHash, randomUUID } from 'node:crypto'
import { Prisma } from '@/generated/prisma/client'
import { fail, recordChange, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { lockBank } from '@/lib/exams/access'
import { newKeys } from '@/lib/question-bank/content'
import { questionKeys } from '@/lib/question-bank/text'
import { breathe, parseQuestions, type FileItem, type FileProblem, type FileQuestion } from './parse-questions'
import { readDocx } from './read-docx'

export const MAX_IMPORT = 5000
const PART = 500
export type PreviewProblem = FileProblem | { code: 'inBank' | 'inBankHidden' | 'inFile' }
export type PreviewQuestion = Omit<FileQuestion, 'problems'> & { problems: PreviewProblem[] }
export type PreviewItem = PreviewQuestion | Exclude<FileItem, FileQuestion>

type Tx = Prisma.TransactionClient
/** 5.11 also finds earlier versions. 5.12 compares only with what the bank has now */
async function inBank(tx: Tx, subjectId: string, exact: string[], similar: string[]) {
  const same = await tx.$queryRaw<{ key: string; hidden: boolean }[]>`
    SELECT v.exact_key AS key, bool_and(q.hidden_at IS NOT NULL) AS hidden
    FROM question_versions v JOIN questions q ON q.id = v.question_id
    WHERE q.subject_id = ${subjectId}::uuid AND v.exact_key = ANY(${exact}) GROUP BY v.exact_key`
  const alike = await tx.$queryRaw<{ key: string }[]>`
    SELECT DISTINCT similar_key AS key FROM questions WHERE subject_id = ${subjectId}::uuid AND similar_key = ANY(${similar})`
  return { same: new Map(same.map((r) => [r.key, r.hidden])), alike: new Set(alike.map((r) => r.key)) }
}

const keysOf = (q: PreviewQuestion) => questionKeys({ text: q.text, options: q.options.map((o) => o.text) })

/** Reads the file and saves only a preview. The file itself is never saved */
export async function prepareImport(
  admin: { id: string }, input: { subjectId: string; fileName: string; file: Buffer }, now: Date
): Promise<Outcome<{ previewId: string }>> {
  const read = await readDocx(input.file)
  if (!read.success) return fail(`questionImport.${read.error}`)
  const items: PreviewItem[] = await parseQuestions(read.data)
  const questions = items.filter((i): i is PreviewQuestion => i.kind === 'question')
  if (questions.length === 0) return fail('questionImport.noQuestions')
  if (questions.length > MAX_IMPORT) return fail('questionImport.tooMany')

  const keys = new Map<PreviewQuestion, ReturnType<typeof keysOf>>()
  for (const [i, q] of questions.entries()) { if (i % 200 === 199) await breathe(); keys.set(q, keysOf(q)) }
  const bank = await inBank(db, input.subjectId, [...keys.values()].map((k) => k.exactKey), [...keys.values()].map((k) => k.similarKey))
  const exact = new Set<string>(), similar = new Set<string>()
  for (const q of questions) {
    const { exactKey, similarKey } = keys.get(q)!
    const hidden = bank.same.get(exactKey)
    if (hidden !== undefined) q.problems.push({ code: hidden ? 'inBankHidden' : 'inBank' })
    else if (exact.has(exactKey)) q.problems.push({ code: 'inFile' })
    if (q.problems.length > 0) continue
    if (bank.alike.has(similarKey) || similar.has(similarKey)) q.notes.push('similar')
    exact.add(exactKey); similar.add(similarKey)
  }
  const { id } = await db.importPreview.create({ data: {
    subjectId: input.subjectId, createdById: admin.id, fileName: input.fileName.slice(0, 200), createdAt: now,
    fileHash: createHash('sha256').update(input.file).digest('hex'), items: items as unknown as Prisma.InputJsonValue,
  } })
  return { success: true, data: { previewId: id } }
}

/** 6.6: selected at first */
export const selectedByDefault = (q: PreviewQuestion) => q.problems.length === 0 && !q.notes.includes('similar')

/** `changed`: the numbers whose selection differs from the default, so the request stays small */
export const importQuestions = (ctx: ChangeContext, input: { previewId: string; changed: number[] }) =>
  runChange<{ imported: number; skipped: number }>(ctx, async (c) => {
    if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
    const preview = await c.tx.importPreview.findUnique({ where: { id: input.previewId, createdById: c.actorId! } })
    if (!preview) { // Confirmed twice: the first one deleted the preview
      const before = await c.tx.questionImport.findUnique({ where: { id: input.previewId, createdById: c.actorId! } })
      return before ? { success: true, data: { imported: before.count, skipped: 0 } } : fail('academics.staleData')
    }
    const { subjectId } = preview
    await lockBank(c, subjectId)
    const changed = new Set(input.changed)
    const chosen = (preview.items as unknown as PreviewItem[]).filter((i): i is PreviewQuestion =>
      i.kind === 'question' && i.problems.length === 0 && selectedByDefault(i) !== changed.has(i.number))
    const keyed = chosen.map((q) => ({ q, ...keysOf(q) }))
    const { same } = await inBank(c.tx, subjectId, keyed.map((k) => k.exactKey), [])
    const fresh = keyed.filter((k) => !same.has(k.exactKey))
    if (fresh.length === 0) return fail('academics.staleData')

    await c.tx.questionImport.create({ data: {
      id: preview.id, subjectId, fileName: preview.fileName, fileHash: preview.fileHash, count: fresh.length, createdById: c.actorId!, createdAt: c.now,
    } })
    const rows = fresh.map((k) => ({ id: randomUUID(), optionKeys: newKeys(), ...k }))
    // In parts, so that Prisma never blocks the server for long. All parts are one transaction
    for (let i = 0; i < rows.length; i += PART) {
      const part = rows.slice(i, i + PART)
      await c.tx.question.createMany({ data: part.map((r) => ({
        id: r.id, subjectId, version: 1, exactKey: r.exactKey, similarKey: r.similarKey, searchText: r.searchText,
        addedById: c.actorId!, importId: preview.id, importNumber: r.q.number, createdAt: c.now,
      })) })
      await c.tx.questionVersion.createMany({ data: part.map((r) => ({
        questionId: r.id, number: 1, text: r.q.text, options: r.q.options.map((o) => o.text), optionKeys: r.optionKeys,
        exactKey: r.exactKey, similarKey: r.similarKey, savedById: c.actorId!, createdAt: c.now,
      })) })
      await c.tx.answerKey.createMany({ data: part.map((r) => ({
        questionId: r.id, number: 1, correctKey: r.optionKeys[r.q.correct!], difficulty: r.q.difficulty,
      })) })
    }
    await c.tx.importPreview.delete({ where: { id: preview.id } })
    await recordChange(c, [{ action: 'questions_imported', details: { subjectId, importId: preview.id, count: fresh.length } }])
    return { success: true, data: { imported: fresh.length, skipped: chosen.length - fresh.length } }
  }, null)

/** 6.13 */
export const hideImport = (ctx: ChangeContext, input: { importId: string }) => runChange<{ hidden: number }>(ctx, async (c) => {
  if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
  const found = await c.tx.questionImport.findUnique({ where: { id: input.importId } })
  if (!found) return fail('academics.staleData')
  await lockBank(c, found.subjectId)
  const { count } = await c.tx.question.updateMany({ where: { importId: found.id, hiddenAt: null }, data: { hiddenAt: c.now } })
  if (count > 0) await recordChange(c, [{ action: 'questions_import_hidden', details: { subjectId: found.subjectId, importId: found.id, count } }])
  return { success: true, data: { hidden: count } }
}, null)

/** 6.12. Runs at every upload and once an hour in the server */
export const deleteOldPreviews = (now: Date) =>
  db.importPreview.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 23 * 3_600_000) } } })
