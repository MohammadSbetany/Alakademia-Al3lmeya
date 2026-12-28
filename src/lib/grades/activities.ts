import { taughtOffering } from '@/lib/academics/access'
import { fail, recordChange, runChange, type Op } from '@/lib/academics/change'
import { planBulk, type Choice, type Conflict } from '@/lib/bulk-save'
import * as rows from '@/lib/db/queries/grade-changes'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { gradeText, hundredths, readNumber } from './display'
import { placeOf } from './effects'
import { compare, decimal, keyOf, ZERO } from './fraction'
import { lockSubjects } from './locks'
import { ACTIVITIES, worth, type EnrollmentFact } from './subject'

// The form of the activities grades, for admin and teachers (Requirement 4). A final grade never changes here, so this needs no
// warnings: until the release no student sees an activities grade

/**
 * One field. `key`: the exact grade out of the percentage of today, for example '17/1', so a grade that was only scaled is no
 * change. Null: no grade. `text`: exact if 2 decimals are enough, because a person changes it. Otherwise, and when the grade is
 * released and there is no field, rounded as everywhere (5.5)
 */
export function activitiesField(e: EnrollmentFact): { key: string | null; text: string } {
  const entered = e.entered.get(ACTIVITIES)
  const percentage = e.offering.activities
  if (!entered?.value || compare(percentage, ZERO) === 0) return { key: null, text: '' }
  const now = worth({ points: entered.value, total: entered.outOf }, percentage)
  return { key: keyOf(now), text: !e.releasedAt && 100n % now.d === 0n ? hundredths(now) : gradeText(now, percentage) }
}

export type ActivitiesInput = {
  offeringId: string
  /** The percentage that the page showed (4.10) */
  percentage: string
  /** `id`: the enrollment. `value`: as typed. `seen`: the keys that may be saved now, as far as the page knows */
  grades: { id: string; value: string; seen: (string | null)[] }[]
}
/** As BulkResult of useBulkSave() */
export type ActivitiesSaved =
  /** Another person changed these grades: nothing was saved (4.9) */
  | { saved: false; conflicts: Conflict<string | null>[] }
  | {
      saved: true
      /** The key of every grade of the request that is saved now */
      values: Record<string, string | null>
      /** Refused, because the grade is released. The others are saved (4.11) */
      released: { id: string; name: string }[]
    }

export const saveActivities: Op<ActivitiesInput, ActivitiesSaved> = (ctx, { offeringId, percentage: shown, grades }) =>
  runChange<ActivitiesSaved>(ctx, async (c) => {
    const isAllowed = async () => c.role === 'ADMIN' || (c.role === 'TEACHER' && (await taughtOffering(c.tx, c.actorId!, offeringId)) !== null)
    if (!(await isAllowed())) return fail('auth.actionForbidden')
    await lockSubjects(c, { offeringIds: [offeringId] })
    if (!(await isAllowed())) return fail('auth.actionForbidden') // The assignment ended during the wait
    const max = (await rows.percentagesOf(c.tx, offeringId))?.get(ACTIVITIES)
    if (max === undefined || hundredths(decimal(max)) !== shown) return fail('academics.staleData')
    if (compare(decimal(max), ZERO) === 0) return fail('grades.noActivities')

    const typed = new Map<string, string | null>()
    for (const { id, value } of grades) {
      const text = readNumber(value, max)
      if (text === undefined) return { ...fail('grades.valueInvalid', id), params: { max: shown } }
      typed.set(id, text)
    }
    // A student who left, or an ID of another offering
    const open = new Set((await rows.openEnrollments(c.tx, [offeringId])).map(({ id }) => id))
    if (typed.size !== grades.length || !grades.every(({ id }) => open.has(id))) return fail('academics.staleData')
    const facts = new Map((await loadFacts(c.tx, [...typed.keys()], c.now)).map((e) => [e.id, e]))

    const stored = new Map([...facts].filter(([, e]) => !e.releasedAt).map(([id, e]) => [id, activitiesField(e).key]))
    const choices = grades.map(({ id, seen }): Choice<string | null> => {
      const text = typed.get(id)!
      return { id, seen, value: text === null ? null : keyOf(decimal(text)) }
    })
    const plan = planBulk(stored, choices)
    if (plan.conflicts.length > 0) return { success: true, data: { saved: false, conflicts: plan.conflicts } }

    const changed = plan.save.map(({ id, old }) => {
      const e = facts.get(id)!
      return { e, old, text: typed.get(id)!, last: e.entered.get(ACTIVITIES) }
    })
    await rows.insertEntries(c.tx, changed.map(({ e, text, last }) => ({
      enrollmentId: e.id, offeringId, examId: null, number: (last?.number ?? 0) + 1, value: text,
      outOf: text === null ? hundredths(last!.outOf) : shown,
    })), { by: c.actorId!, now: c.now })
    await recordChange(c, changed.map(({ e, old, text, last }) => ({
      action: text === null ? 'activities_grade_cleared' : old === null ? 'activities_grade_recorded' : 'activities_grade_changed',
      details: {
        ...placeOf(e), old: last?.value ? hundredths(last.value) : null, oldOutOf: last?.value ? hundredths(last.outOf) : null,
        new: text, outOf: shown,
      },
    })))
    const names = await rows.namesOf(c.tx, plan.unknown.map((id) => facts.get(id)!.studentId))
    return {
      success: true,
      data: {
        saved: true,
        values: Object.fromEntries(choices.filter(({ id }) => stored.has(id)).map(({ id, value }) => [id, value])),
        released: plan.unknown.map((id) => ({ id, name: names.get(facts.get(id)!.studentId)! })),
      },
    }
  }, null)
