import {
  DONE, fail, recordChange, runChange, type Change, type ChangeContext, type Op, type Outcome,
} from '@/lib/academics/change'
import {
  addQuestion, changeHidden, findByKey, findQuestionPlace, loadVersion, nextVersion, useVersion, writeVersion,
} from '@/lib/db/queries/question-versions'
import {
  checkContent, keepKeys, newKeys, sameContent, store, type Content, type ContentInput, type StoredContent,
} from './content'
import { lockBank, mayUseBank } from './locks'
import type { BankQuestion, SaveOutcome, Twin } from './outcome'
import { questionKeys } from './text'

type Save<I, T> = (ctx: ChangeContext, input: I) => Promise<SaveOutcome<T>>

/** runChange() knows only an Outcome, so a twin leaves the transaction as an error, which undoes everything */
export async function runSave<T>(
  ctx: ChangeContext,
  work: (c: Change) => Promise<SaveOutcome<T>>
): Promise<SaveOutcome<T>> {
  let twin: Twin | null = null
  const outcome = await runChange<T>(
    ctx,
    async (c) => {
      twin = null // The work can run again after a deadlock
      const result = await work(c)
      if (!('reason' in result)) return result
      twin = result
      return fail('questionBank.duplicate')
    },
    null
  )
  return twin ?? outcome
}

/** 3.7 and 3.8, with the lock of the bank. `ownId`: the question that is edited */
async function findTwin(
  c: Change,
  subjectId: string,
  content: StoredContent,
  ownId: string | null,
  similarToo: boolean
): Promise<Twin | null> {
  const { exactKey, similarKey } = questionKeys(content)
  const same = await findByKey(c.tx, subjectId, { exactKey }, ownId)
  if (same) return { success: false, reason: 'duplicate', question: same }
  const similar = similarToo ? await findByKey(c.tx, subjectId, { similarKey }, ownId) : null
  return similar && { success: false, reason: 'similar', question: similar }
}

/** The caller has checked the rights and holds the lock of the bank. Also for a new question inside an exam (8.5) */
export async function addToBank(
  c: Change,
  subjectId: string,
  id: string,
  content: Content,
  addAnyway: boolean
): Promise<SaveOutcome<{ id: string }>> {
  const before = await findQuestionPlace(c.tx, id)
  if (before) {
    // AS 20.9: sent twice. With another content it is not the same request, and "saved" would be wrong
    const first = before.subjectId === subjectId && before.addedById === c.actorId && (await loadVersion(c.tx, id, 1))
    return first && sameContent(first, store(content, first.optionKeys))
      ? { success: true, data: { id } }
      : fail('academics.staleData')
  }
  const stored = store(content, newKeys())
  const twin = await findTwin(c, subjectId, stored, null, !addAnyway)
  if (twin) return twin
  await addQuestion(c, subjectId, id, stored)
  await recordChange(c, [{ action: 'question_created', details: { subjectId, questionId: id } }])
  return { success: true, data: { id } }
}

export const createQuestion: Save<
  { id: string; subjectId: string; content: ContentInput; addAnyway: boolean },
  { id: string }
> = (ctx, input) =>
  runSave(ctx, async (c) => {
    if (!(await mayUseBank(c, input.subjectId))) return fail('auth.actionForbidden')
    const checked = checkContent(input.content)
    if (!checked.ok) return fail(checked.error)
    if (!(await lockBank(c, input.subjectId))) return fail('academics.staleData')
    if (!(await mayUseBank(c, input.subjectId))) return fail('auth.actionForbidden') // The assignment ended during the wait
    return addToBank(c, input.subjectId, input.id, checked.content, input.addAnyway)
  })

/**
 * The next version of the bank, with the lock of the bank. Also for a correction inside an exam (10.4).
 * The caller has compared the content with `now`, the version of the bank.
 */
export async function saveInBank(
  c: Change,
  subjectId: string,
  now: BankQuestion,
  stored: StoredContent,
  addAnyway: boolean
): Promise<SaveOutcome<{ version: number }>> {
  // An old similar pair does not stop every edit
  const newText = questionKeys(now).similarKey !== questionKeys(stored).similarKey
  const twin = await findTwin(c, subjectId, stored, now.id, newText && !addAnyway)
  if (twin) return twin

  const version = await nextVersion(c.tx, now.id)
  await writeVersion(c, now.id, version, stored)
  await useVersion(c.tx, now.id, version, stored)
  const details = { subjectId, questionId: now.id, old: { version: now.version }, new: { version } }
  await recordChange(c, [{ action: 'question_updated', details }])
  return { success: true, data: { version } }
}

export const editQuestion: Save<
  { id: string; seenVersion: number; content: ContentInput; addAnyway: boolean },
  { version: number }
> = (ctx, input) =>
  runSave(ctx, async (c) => {
    const place = await placeFor(c, input.id)
    if (!place.success) return place
    const { subjectId } = place.data
    const checked = checkContent(input.content)
    if (!checked.ok) return fail(checked.error)
    await lockBank(c, subjectId)
    if (!(await mayUseBank(c, subjectId))) return fail('auth.actionForbidden') // As in createQuestion()
    const now = (await loadVersion(c.tx, input.id))! // A question is never deleted
    const stored = store(checked.content, keepKeys(now, checked.content.options))
    if (sameContent(now, stored)) return { success: true, data: { version: now.version } } // 15.3, or sent twice
    if (now.version !== input.seenVersion) return { success: false, reason: 'changed', question: now }
    return saveInBank(c, subjectId, now, stored, input.addAnyway)
  })

type Place = { subjectId: string; addedById: string }

/** The rights of 2.3. Another ID and a wrong one look the same to a teacher */
async function placeFor(c: Change, questionId: string): Promise<Outcome<Place>> {
  const place = await findQuestionPlace(c.tx, questionId)
  if (place ? await mayUseBank(c, place.subjectId) : c.role === 'ADMIN') {
    return place ? { success: true, data: place } : fail('academics.staleData')
  }
  return fail('auth.actionForbidden')
}

/** 4.5: a teacher only own questions */
export const setHidden: Op<{ id: string; hidden: boolean }> = (ctx, { id, hidden }) =>
  runChange(
    ctx,
    async (c) => {
      const place = await placeFor(c, id)
      if (!place.success) return place
      const { subjectId, addedById } = place.data
      if (c.role !== 'ADMIN' && addedById !== c.actorId) return fail('auth.actionForbidden')
      await lockBank(c, subjectId)
      if (!(await mayUseBank(c, subjectId))) return fail('auth.actionForbidden')
      if (await changeHidden(c.tx, id, hidden, c.now)) {
        const action = hidden ? 'question_hidden' : 'question_shown'
        await recordChange(c, [{ action, details: { subjectId, questionId: id } }])
      }
      return DONE
    },
    null
  )
