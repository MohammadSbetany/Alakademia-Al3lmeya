import { randomUUID } from 'node:crypto'
import type { YearResult } from '@/generated/prisma/client'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByMembership, loadByMemberships } from '@/lib/db/queries/academic-state'
import { hebronNow, type Day } from './calendar'
import {
  DONE, fail, recordChange, runChange, type Change, type Confirmed, type Op, type Outcome,
} from './change'
import { planClosing, reopenWarnings, saveClosing } from './corrections'
import { resultWarnings } from './later-specs'
import { clashWarnings, offeringsTaken } from './lecture-clashes'
import { enrollmentStatus, latestMain } from './rules'
import type { MembershipState, StudentState } from './state'
import { groupWarnings, unconfirmed, warningsFor, type Warning } from './warnings'

// The result of a year (Requirement 14). It has no grade: until spec 8, admin decides it by hand.

export type Found = { student: StudentState; membership: MembershipState }

/**
 * No class and no place depends on the result of single subjects. So an automatic change may record, change and
 * withdraw it whenever their grades change (8.11, 14.13)
 */
const followsGrades = (c: Change, m: MembershipState) => c.automatic && m.kind === 'SUBJECT_ONLY'

/** 8.11: single subjects get a result when all of them are completed */
export function canHaveResult({ student, membership: m }: Found, today: Day): boolean {
  if (m.mistakeActionId) return false
  if (m.kind === 'MAIN') return true
  const statuses = student.enrollments.filter((e) => e.membershipId === m.id).map((e) => enrollmentStatus(student, e, today))
  return statuses.includes('COMPLETED') && !statuses.includes('ACTIVE')
}

const mayRecord = (c: Change, found: Found) =>
  canHaveResult(found, c.today) || (!found.membership.mistakeActionId && followsGrades(c, found.membership))

function warningsOf(c: Change, { student, membership: m }: Found, result: YearResult): Warning[] {
  const warnings: Warning[] = []
  if (m.result) {
    const newest = latestMain(student)
    if (newest && newest.openedAt > m.openedAt && !followsGrades(c, m)) {
      warnings.push({ code: 'W17', params: { class: newest.class.name } })
    }
    return warnings
  }
  if (m.kind === 'MAIN' && c.today <= m.class.year.semesterEnd.SECOND) warnings.push({ code: 'W13', params: {} })
  if (m.endedOn) warnings.push({ code: 'W14', params: { label: result } })
  return warnings
}

/** `shown`: the result that the page showed, null for none (20.13). An automatic change has no page */
type ShownResult = { id: string; shown?: YearResult | null }
type Results = { memberships: ShownResult[]; result: YearResult } & Confirmed
type Withdrawal = { memberships: [{ id: string; shown?: YearResult }]; result: null } & Confirmed

/**
 * Inside a change that is open already, for spec 8: it reads the grades under the same lock (21.10).
 * `result: null` withdraws. Not for Server Actions.
 */
export const recordYearResultIn = (c: Change, input: Results | Withdrawal): Promise<Outcome<null>> =>
  input.result === null ? withdraw(c, input) : record(c, input)

/**
 * 14.1 to 14.11, for one or several memberships, also to change a result. The enrollments stay as they are:
 * a result completes the active ones (4).
 */
export const recordYearResult: Op<Results> = (ctx, input) => runChange(ctx, (c) => record(c, input))

async function record(c: Change, { memberships, result, confirmed }: Results): Promise<Outcome<null>> {
  const ids = [...new Set(memberships.map((m) => m.id))]
  const all = await loadByMemberships(c.tx, ids)
  if (all.length < ids.length || !all.every((found) => mayRecord(c, found))) {
    return fail('academics.staleData')
  }
  const changes = all.filter((found) => found.membership.result !== result)
  if (changes.length === 0) return DONE // Also the same request sent twice (20.9)
  const isOld = ({ membership }: Found) =>
    memberships.some(({ id, shown }) => id === membership.id && shown !== undefined && shown !== membership.result)
  if (changes.some(isOld)) return fail('academics.staleData')

  // One group per student, also when two memberships of the same student are selected
  const warnings = new Map<StudentState, Warning[]>()
  for (const found of changes) {
    const { student, membership } = found
    const more = c.automatic ? [] : await resultWarnings(c.tx, student, membership, result)
    warnings.set(student, [...(warnings.get(student) ?? []), ...warningsOf(c, found, result), ...more])
  }
  const groups = [...warnings].flatMap(([student, list]) => groupWarnings(student, list))
  const stop = unconfirmed(groups, confirmed, c.automatic)
  if (stop) return { success: false, warnings: stop }

  const saves = changes.map((found) => ({ ...found, actionId: randomUUID() }))
  await rows.insertActions(c.tx, saves.map((x) => ({ id: x.actionId, studentId: x.student.id })), c)
  const results = saves.map((x) => ({ membershipId: x.membership.id, actionId: x.actionId }))
  await rows.saveResults(c.tx, result, results, c.now)
  await recordChange(
    c,
    saves.map(({ student, membership: m, actionId }) => ({
      action: m.result ? 'year_result_changed' : 'year_result_recorded',
      details: {
        actionId, studentId: student.id, classId: m.class.id, membershipId: m.id, old: m.result, new: result,
        warnings: warningsFor(groups, student.id),
      },
    }))
  )
  return DONE
}

/**
 * 14.12, 14.14: back to what it was before the result: open, or left. No enrollment is opened, because a
 * result ended none.
 */
export const withdrawYearResult: Op<{ membershipId: string; shown?: YearResult } & Confirmed> = (
  ctx,
  { membershipId, shown, confirmed }
) => runChange(ctx, (c) => withdraw(c, { memberships: [{ id: membershipId, shown }], result: null, confirmed }))

async function withdraw(c: Change, { memberships, confirmed }: Withdrawal): Promise<Outcome<null>> {
  const [{ id: membershipId, shown }] = memberships
  const found = await loadByMembership(c.tx, membershipId)
  if (!found || found.membership.mistakeActionId) return fail('academics.staleData')
  const { student, membership: m } = found
  // Withdrawn since the page was opened, for example by the same request
  if (!m.result && (shown || c.automatic)) return DONE
  if (!m.result || (shown && shown !== m.result)) return fail('academics.staleData')
  const opens = !m.endedOn && !followsGrades(c, m)
  const closing = opens ? planClosing(student, m, c.today) : { closeMoves: [], closeEnds: [] }
  if ('error' in closing) return fail(closing.error)
  const warnings = followsGrades(c, m)
    ? []
    : reopenWarnings(student, { ...m, result: null }, c.today, closing.closes)
  // The result ended no enrollment, so only those of the class that closes now move
  const counting = student.enrollments.filter((e) => !e.endedOn && !closing.closeEnds.includes(e))
  const takes = offeringsTaken(closing.closeMoves.map((e) => e.offering), counting.map((e) => e.offering))
  const [clashes] = await clashWarnings(c.tx, [takes], hebronNow(c.now))
  const groups = groupWarnings(student, [...warnings, ...clashes])
  const stop = unconfirmed(groups, confirmed, c.automatic)
  if (stop) return { success: false, warnings: stop }

  const actionId = randomUUID()
  await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id }], c)
  const transferred = await saveClosing(c, student, m, closing, actionId)
  await rows.clearResult(c.tx, membershipId, opens ? c.now : undefined)
  await recordChange(c, [
    {
      action: 'year_result_withdrawn',
      details: {
        actionId, studentId: student.id, classId: m.class.id, membershipId, old: m.result,
        warnings: warningsFor(groups, student.id),
      },
    },
    ...transferred,
  ])
  return DONE
}
