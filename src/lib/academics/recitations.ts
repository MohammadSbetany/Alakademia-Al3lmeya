import type { RecitationResult } from '@/generated/prisma/client'
import * as rows from '@/lib/db/queries/academic-changes'
import { findRecitationsInUse } from '@/lib/db/queries/academic-state'
import { teachesStudent } from './access'
import type { Day } from './calendar'
import { changes, DONE, fail, isOldPage, recordChange, runChange, type Change, type Op } from './change'
import { placeAfter } from './later-specs'

// The year 3 recitation: 2 juz' in one session (Requirement 16). It changes no membership (16.15).

export type Recitation = { result: RecitationResult; recitedOn: Day }
/** The form starts without a result (16.1) */
type RecitationForm = { result?: RecitationResult | null; recitedOn: Day }

/** 16.2, 16.3 */
function check({ result, recitedOn }: RecitationForm, { today }: Change): Recitation | ReturnType<typeof fail> {
  if (!result) return fail('academics.recitationResultRequired', 'result')
  if (recitedOn > today) return fail('academics.recitationDateInvalid', 'recitedOn')
  return { result, recitedOn }
}

/** After every change of the entries. The one in use can be another one than the one that was saved */
async function placeIfPassed(c: Change, studentId: string): Promise<void> {
  const [inUse] = await findRecitationsInUse(c.tx, [studentId])
  if (inUse?.result === 'PASSED') await placeAfter(c, [studentId])
}

const isSame = (a: Recitation, b: Recitation) => a.result === b.result && a.recitedOn === b.recitedOn

/**
 * 16.4 to 16.9, for admin and teachers. The form makes the `id`, because two equal entries are allowed,
 * and the same one sent twice must be saved once (20.9).
 */
export const recordRecitation: Op<{ id: string; studentId: string } & RecitationForm> = (
  ctx,
  { id, studentId, ...form }
) =>
  runChange(ctx, async (c) => {
    const { actorId, role } = c
    if (actorId === null) return fail('auth.actionForbidden')
    // First, so a teacher learns nothing about other students, not even which IDs exist (16.6)
    const allowed = role === 'ADMIN' || (role === 'TEACHER' && (await teachesStudent(c.tx, actorId, studentId)))
    if (!allowed) return fail('auth.actionForbidden')
    const values = check(form, c)
    if ('error' in values) return values

    const known = await rows.findRecitation(c.tx, id)
    if (known) {
      const isRepeat = known.studentId === studentId && known.recordedById === actorId && isSame(known, values)
      return isRepeat && !known.cancelled ? DONE : fail('academics.staleData')
    }
    const student = await rows.findPerson(c.tx, studentId)
    if (!student) return fail('academics.staleData')
    if (student.role !== 'STUDENT') return fail('academics.notStudent')
    if (role === 'TEACHER') {
      const [inUse] = await findRecitationsInUse(c.tx, [studentId])
      if (inUse?.result === 'PASSED') return fail('academics.recitationAlreadyPassed')
    }

    await rows.insertRecitation(c.tx, { id, studentId, recordedById: actorId, ...values }, c.now)
    await recordChange(c, [
      { action: 'year3_recitation_recorded', details: { recitationId: id, studentId, new: values } },
    ])
    await placeIfPassed(c, studentId)
    return DONE
  })

/** The entry that admin changes or cancels. Not for teachers, also not their own entry (16.10) */
async function openEntry(c: Change, id: string) {
  if (c.actorId === null || c.role !== 'ADMIN') return fail('auth.actionForbidden')
  const found = await rows.findRecitation(c.tx, id)
  if (!found || found.cancelled) return fail('academics.staleData')
  const { studentId, result, recitedOn } = found
  return { adminId: c.actorId, studentId, old: { result, recitedOn } }
}

/** 16.10, 16.11. `shown` is what the page showed when it was opened (20.13) */
export const changeRecitation: Op<{ id: string; shown?: Recitation } & RecitationForm> = (ctx, { id, shown, ...form }) =>
  runChange(ctx, async (c) => {
    const entry = await openEntry(c, id)
    if ('error' in entry) return entry
    const values = check(form, c)
    if ('error' in values) return values
    const { adminId, studentId, old } = entry
    const changed = changes(old, values)
    if (!changed) return DONE
    if (isOldPage(changed, shown)) return fail('academics.staleData')

    await rows.saveRecitation(c.tx, id, old, values, adminId, c.now)
    await recordChange(c, [
      { action: 'year3_recitation_changed', details: { recitationId: id, studentId, old, new: values } },
    ])
    await placeIfPassed(c, studentId)
    return DONE
  })

/** 16.10, 16.11, for an entry made by mistake. Then the entry before it is in use again */
export const cancelRecitation: Op<{ id: string }> = (ctx, { id }) =>
  runChange(ctx, async (c) => {
    const entry = await openEntry(c, id)
    if ('error' in entry) return entry
    const { adminId, studentId, old } = entry
    await rows.saveRecitation(c.tx, id, old, null, adminId, c.now)
    await recordChange(c, [{ action: 'year3_recitation_cancelled', details: { recitationId: id, studentId, old } }])
    await placeIfPassed(c, studentId)
    return DONE
  })
