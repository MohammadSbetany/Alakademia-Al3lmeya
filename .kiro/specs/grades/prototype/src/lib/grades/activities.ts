import { taughtOffering } from '@/lib/academics/access'
import { fail, recordChange, runChange, type ChangeContext } from '@/lib/academics/change'
import { planBulk, type Choice, type Conflict } from '@/lib/bulk-save'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { lockBank } from '@/lib/exams/access'
import { gradeText, hundredths, readNumber } from './display'
import { enter } from './operations'
import { toDecimal, type Entry } from './effects'
import { compare, decimal, keyOf, ZERO, type Fraction } from './fraction'
import { ACTIVITIES, partsOf, worth, type EnrollmentFact } from './subject'

/** What a field of the form stands for: the exact grade out of the percentage of today, so a scaled grade is no change. Null: no grade */
export function fieldOf(e: EnrollmentFact): { key: string | null; text: string } {
  const entered = e.entered.get(ACTIVITIES), percentage = e.offering.activities
  if (!entered?.value || compare(percentage, ZERO) === 0) return { key: null, text: '' }
  const now: Fraction = worth({ points: entered.value, total: entered.outOf }, percentage)
  const exact = 100n % now.d === 0n // Two decimals say it exactly. A scaled grade that needs more is shown as everywhere else
  return { key: keyOf(now), text: exact ? hundredths(now) : gradeText(now, percentage) }
}

export type ActivitiesInput = { offeringId: string; percentage: string; grades: { id: string; value: string; seen: (string | null)[] }[] }
export type ActivitiesSaved = { values: Record<string, string | null>; conflicts: Conflict<string | null>[]; released: { id: string; name: string }[] }

/**
 * 4.1 to 4.12, for admin and teachers. One request for all students that changed.
 * A conflict saves nothing. A student whose grade was released in the meantime is refused and the others are saved (4.11)
 */
export const saveActivities = (ctx: ChangeContext, input: ActivitiesInput) => runChange<ActivitiesSaved>(ctx, async (c) => {
  if (c.role !== 'ADMIN' && !(c.role === 'TEACHER' && await taughtOffering(c.tx, c.actorId!, input.offeringId))) return fail('auth.actionForbidden')
  const offering = await c.tx.offering.findUnique({ where: { id: input.offeringId }, select: { subjectId: true } })
  if (!offering || !(await lockBank(c, offering.subjectId))) return fail('academics.staleData')
  const rows = await c.tx.enrollment.findMany({
    where: { offeringId: input.offeringId, endedOn: null, membership: { mistakeActionId: null } }, select: { id: true, membership: { select: { student: { select: { fullName: true } } } } },
  })
  const names = new Map(rows.map((r) => [r.id, r.membership.student.fullName]))
  const facts = new Map((await loadFacts(c.tx, input.grades.map((g) => g.id).filter((id) => names.has(id)), c.now)).map((e) => [e.id, e]))
  const { activitiesPercentage } = await c.tx.offering.findUniqueOrThrow({ where: { id: input.offeringId } })
  const percentage = decimal(activitiesPercentage.toString()), max = toDecimal(percentage)
  if (hundredths(percentage) !== input.percentage || compare(percentage, ZERO) === 0) return fail('academics.staleData') // 4.10

  const choices: Choice<string | null>[] = [], texts = new Map<string, string | null>()
  for (const g of input.grades) {
    const value = readNumber(g.value, max)
    if (value === undefined) return { ...fail('grades.valueInvalid', g.id), params: { max: hundredths(percentage) } }
    texts.set(g.id, value)
    choices.push({ id: g.id, value: value === null ? null : keyOf(decimal(value)), seen: g.seen })
  }
  if (choices.some((x) => !facts.has(x.id))) return fail('academics.staleData') // Somebody left the offering
  // 7.1: a final grade is changed on the page of admin, with the warnings. Here it is refused for everybody
  const open = new Map([...facts].filter(([, e]) => !e.releasedAt).map(([id, e]) => [id, fieldOf(e).key]))
  const plan = planBulk(open, choices)
  const values = () => Object.fromEntries(choices.filter((x) => open.has(x.id)).map((x) => [x.id, x.value]))
  if (plan.conflicts.length > 0) return { success: true, data: { values: {}, conflicts: plan.conflicts, released: [] } } // 4.9: nothing is saved
  const entries: Entry[] = []
  for (const { id, old, value } of plan.save) {
    const e = facts.get(id)!, had = e.entered.get(ACTIVITIES), text = texts.get(id)!
    await enter(c, e, partsOf(e.offering).at(-1)!, text)
    entries.push({ action: value === null ? 'activities_grade_cleared' : old === null ? 'activities_grade_recorded' : 'activities_grade_changed', details: {
      studentId: e.studentId, enrollmentId: id, offeringId: e.offering.id, classId: e.classId,
      old: had?.value ? toDecimal(had.value) : null, oldOutOf: had?.value ? toDecimal(had.outOf) : null, new: text, outOf: hundredths(percentage),
    } })
  }
  await recordChange(c, entries)
  return { success: true, data: { values: values(), conflicts: [], released: plan.unknown.map((id) => ({ id, name: names.get(id)! })) } }
}, null)
