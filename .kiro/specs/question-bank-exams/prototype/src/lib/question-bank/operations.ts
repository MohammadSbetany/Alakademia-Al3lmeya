import type { Prisma } from '@/generated/prisma/client'
import { fail, recordChange, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { lockBank, mayUseBank } from '@/lib/exams/access'
import { checkContent, keepKeys, newKeys, sameContent, store, type ContentInput, type StoredContent } from './content'
import { questionKeys } from './text'

/** Besides an Outcome: the question that stops the save */
export type SaveOutcome<T> = Outcome<T> | {
  success: false
  /** duplicate: 3.7. similar: 3.8, can be saved with addAnyway. changed: 4.8, another person saved first */
  reason: 'duplicate' | 'similar' | 'changed'
  question: BankQuestion
}
export type BankQuestion = StoredContent & { id: string; version: number; hidden: boolean }

/** Every version is written here, together with its answer key */
export async function writeVersion(
  c: Change, questionId: string, number: number, s: StoredContent, onlyForExamId: string | null = null
): Promise<void> {
  const { exactKey, similarKey } = questionKeys(s)
  await c.tx.questionVersion.create({ data: {
    questionId, number, text: s.text, options: s.options, optionKeys: s.optionKeys, exactKey, similarKey, onlyForExamId,
    savedById: c.actorId!, createdAt: c.now,
  } })
  await c.tx.answerKey.create({ data: { questionId, number, correctKey: s.correctKey, difficulty: s.difficulty } })
}

export async function loadVersion(tx: Prisma.TransactionClient, questionId: string, number?: number): Promise<BankQuestion | null> {
  const q = await tx.question.findUnique({ where: { id: questionId } })
  if (!q) return null
  const v = await tx.questionVersion.findUniqueOrThrow({
    where: { questionId_number: { questionId, number: number ?? q.version } }, include: { answerKey: true },
  })
  return {
    id: q.id, version: v.number, hidden: q.hiddenAt !== null, text: v.text, options: v.options, optionKeys: v.optionKeys,
    correctKey: v.answerKey!.correctKey, difficulty: v.answerKey!.difficulty,
  }
}

/** 3.7 and 3.8, under the lock of the bank. `ownId`: the question that is edited */
export async function findTwin(
  c: Change, subjectId: string, s: StoredContent, ownId: string | null, addAnyway: boolean
): Promise<Exclude<SaveOutcome<never>, Outcome<never>> | null> {
  const { exactKey, similarKey } = questionKeys(s)
  const not = ownId ? { id: { not: ownId } } : {}
  const same = await c.tx.question.findFirst({ where: { subjectId, exactKey, ...not }, select: { id: true } })
  if (same) return { success: false, reason: 'duplicate', question: (await loadVersion(c.tx, same.id))! }
  if (addAnyway) return null
  const similar = await c.tx.question.findFirst({ where: { subjectId, similarKey, ...not }, select: { id: true }, orderBy: { createdAt: 'asc' } })
  return similar && { success: false, reason: 'similar', question: (await loadVersion(c.tx, similar.id))! }
}

/** Adds a question. The lock of the bank is held already. Also for a new question inside an exam (8.5) */
export async function insertQuestion(c: Change, subjectId: string, id: string, s: StoredContent): Promise<void> {
  // The first version and the question point to each other; that key is checked at the end of the transaction
  await c.tx.question.create({ data: {
    id, subjectId, version: 1, ...questionKeys(s), addedById: c.actorId!, createdAt: c.now,
  } })
  await writeVersion(c, id, 1, s)
  await recordChange(c, [{ action: 'question_created', details: { subjectId, questionId: id } }])
}

/** The next version becomes the one of the bank */
export async function setBankVersion(c: Change, subjectId: string, id: string, old: number, s: StoredContent): Promise<number> {
  const number = await nextNumber(c, id)
  await writeVersion(c, id, number, s)
  await c.tx.question.update({ where: { id }, data: { version: number, ...questionKeys(s) } })
  await recordChange(c, [{ action: 'question_updated', details: { subjectId, questionId: id, old: { version: old }, new: { version: number } } }])
  return number
}
export async function nextNumber(c: Change, id: string): Promise<number> {
  return ((await c.tx.questionVersion.aggregate({ where: { questionId: id }, _max: { number: true } }))._max.number ?? 0) + 1
}

/** runChange() knows only Outcome, so a twin travels through it as an error value */
export async function runSave<T>(ctx: ChangeContext, work: (c: Change) => Promise<SaveOutcome<T>>): Promise<SaveOutcome<T>> {
  let twin: SaveOutcome<T> | null = null
  const outcome = await runChange<T>(ctx, async (c) => {
    twin = null
    const result = await work(c)
    if (!('reason' in result)) return result
    twin = result
    return fail('questionBank.duplicate') // Rolls back
  }, null)
  return twin ?? outcome
}

export const createQuestion = (ctx: ChangeContext, input: { id: string; subjectId: string; content: ContentInput; addAnyway: boolean }) =>
  runSave<{ id: string }>(ctx, async (c) => {
    if (!(await mayUseBank(c, input.subjectId))) return fail('auth.actionForbidden')
    const checked = checkContent(input.content)
    if (!checked.ok) return fail(checked.error)
    if (!(await lockBank(c, input.subjectId))) return fail('academics.staleData')
    const s = store(checked.content, newKeys())
    const before = await loadVersion(c.tx, input.id)
    if (before) { // Sent twice (AS 20.9)
      const own = await c.tx.question.findFirst({ where: { id: input.id, subjectId: input.subjectId, addedById: c.actorId! } })
      return own && questionKeys(before).exactKey === questionKeys(s).exactKey ? { success: true, data: { id: input.id } } : fail('academics.staleData')
    }
    const twin = await findTwin(c, input.subjectId, s, null, input.addAnyway)
    if (twin) return twin
    await insertQuestion(c, input.subjectId, input.id, s)
    return { success: true, data: { id: input.id } }
  })

export const editQuestion = (ctx: ChangeContext, input: { id: string; seenVersion: number; content: ContentInput; addAnyway: boolean }) =>
  runSave<{ version: number }>(ctx, async (c) => {
    const found = await c.tx.question.findUnique({ where: { id: input.id }, select: { subjectId: true } })
    if (!found) return fail(c.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden')
    if (!(await mayUseBank(c, found.subjectId))) return fail('auth.actionForbidden')
    const checked = checkContent(input.content)
    if (!checked.ok) return fail(checked.error)
    await lockBank(c, found.subjectId)
    return changeInBank(c, found.subjectId, input.id, input.seenVersion, store(checked.content, [1, 2, 3, 4]), input.addAnyway)
  })

/** The lock of the bank is held. `wanted.optionKeys` are calculated here from the version before */
export async function changeInBank(
  c: Change, subjectId: string, id: string, seenVersion: number, wanted: StoredContent, addAnyway: boolean
): Promise<SaveOutcome<{ version: number }>> {
  const now = (await loadVersion(c.tx, id))!
  const correct = wanted.optionKeys.indexOf(wanted.correctKey)
  const optionKeys = keepKeys(now, wanted.options)
  const s: StoredContent = { ...wanted, optionKeys, correctKey: optionKeys[correct] }
  if (sameContent(now, s)) return { success: true, data: { version: now.version } } // 15.3, and the same edit sent twice
  if (now.version !== seenVersion) return { success: false, reason: 'changed', question: now }
  const newText = questionKeys(now).similarKey !== questionKeys(s).similarKey
  const twin = await findTwin(c, subjectId, s, id, addAnyway || !newText)
  if (twin) return twin
  return { success: true, data: { version: await setBankVersion(c, subjectId, id, now.version, s) } }
}

export const setHidden = (ctx: ChangeContext, input: { id: string; hidden: boolean }) => runChange<null>(ctx, async (c) => {
  const q = await c.tx.question.findUnique({ where: { id: input.id }, select: { subjectId: true, addedById: true } })
  const own = q && (c.role === 'ADMIN' || q.addedById === c.actorId) && await mayUseBank(c, q.subjectId)
  if (!own) return fail(!q && c.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden')
  await lockBank(c, q.subjectId)
  const { count } = await c.tx.question.updateMany({
    where: { id: input.id, hiddenAt: input.hidden ? null : { not: null } }, data: { hiddenAt: input.hidden ? c.now : null },
  })
  if (count > 0) await recordChange(c, [{ action: input.hidden ? 'question_hidden' : 'question_shown', details: { subjectId: q.subjectId, questionId: input.id } }])
  return { success: true, data: null }
}, null)
