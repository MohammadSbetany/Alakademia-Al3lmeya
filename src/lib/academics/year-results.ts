import { randomUUID } from 'node:crypto'
import type { YearResult } from '@/generated/prisma/client'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByMembership, loadByMemberships } from '@/lib/db/queries/academic-state'
import type { Day } from './calendar'
import { DONE, fail, recordChange, runChange, type Confirmed, type Op } from './change'
import { planClosing, reopenWarnings, saveClosing } from './corrections'
import { enrollmentStatus, latestMain } from './rules'
import type { MembershipState, StudentState } from './state'
import { groupWarnings, unconfirmed, warningsFor, type Warning } from './warnings'

// The result of a year (Requirement 14). It has no grade: until spec 8, admin decides it by hand.

export type Found = { student: StudentState; membership: MembershipState }

/** 8.11: single subjects get a result when all of them are completed */
export function canHaveResult({ student, membership: m }: Found, today: Day): boolean {
  if (m.mistakeActionId) return false
  if (m.kind === 'MAIN') return true
  const statuses = student.enrollments.filter((e) => e.membershipId === m.id).map((e) => enrollmentStatus(student, e, today))
  return statuses.includes('COMPLETED') && !statuses.includes('ACTIVE')
}

function resultWarnings({ student, membership: m }: Found, result: YearResult, today: Day): Warning[] {
  const warnings: Warning[] = []
  if (m.result) {
    const newest = latestMain(student)
    if (newest && newest.openedAt > m.openedAt) warnings.push({ code: 'W17', params: { class: newest.class.name } })
    return warnings
  }
  if (m.kind === 'MAIN' && today <= m.class.year.semesterEnd.SECOND) warnings.push({ code: 'W13', params: {} })
  if (m.endedOn) warnings.push({ code: 'W14', params: { label: result } })
  return warnings
}

/** `shown`: the result that the page showed, null for none (20.13). An automatic change has no page */
type ShownResult = { id: string; shown?: YearResult | null }

/**
 * 14.1 to 14.11, for one or several memberships, also to change a result. The enrollments stay as they are:
 * a result completes the active ones (4). Spec 8 calls it as an automatic change (21.10).
 */
export const recordYearResult: Op<{ memberships: ShownResult[]; result: YearResult } & Confirmed> = (
  ctx,
  { memberships, result, confirmed }
) =>
  runChange(ctx, async (c) => {
    const ids = [...new Set(memberships.map((m) => m.id))]
    const all = await loadByMemberships(c.tx, ids)
    if (all.length < ids.length || !all.every((found) => canHaveResult(found, c.today))) {
      return fail('academics.staleData')
    }
    const changes = all.filter((found) => found.membership.result !== result)
    if (changes.length === 0) return DONE // Also the same request sent twice (20.9)
    const isOld = ({ membership }: Found) =>
      memberships.some(({ id, shown }) => id === membership.id && shown !== undefined && shown !== membership.result)
    if (changes.some(isOld)) return fail('academics.staleData')

    // One group per student, also when two memberships of the same student are selected
    const groups = [...new Set(changes.map((found) => found.student))].flatMap((student) =>
      groupWarnings(
        student,
        changes.flatMap((found) => (found.student === student ? resultWarnings(found, result, c.today) : []))
      )
    )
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
  })

/**
 * 14.12, 14.14: back to what it was before the result: open, or left. No enrollment is opened, because a
 * result ended none.
 */
export const withdrawYearResult: Op<{ membershipId: string; shown?: YearResult } & Confirmed> = (
  ctx,
  { membershipId, shown, confirmed }
) =>
  runChange(ctx, async (c) => {
    const found = await loadByMembership(c.tx, membershipId)
    if (!found || found.membership.mistakeActionId) return fail('academics.staleData')
    const { student, membership: m } = found
    if (!m.result && shown) return DONE // Withdrawn since the page was opened, for example by the same request
    if (!m.result || (shown && shown !== m.result)) return fail('academics.staleData')
    const opens = !m.endedOn
    const closing = opens ? planClosing(student, m, c.today) : { closeMoves: [], closeEnds: [] }
    if ('error' in closing) return fail(closing.error)
    const groups = groupWarnings(student, reopenWarnings(student, { ...m, result: null }, c.today, closing.closes))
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
  })
