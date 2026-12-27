import { randomUUID } from 'node:crypto'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByMembership } from '@/lib/db/queries/academic-state'
import { offeringsOf } from '@/lib/db/queries/grade-changes'
import { confirmedFor, withGradeEffects } from '@/lib/grades/effects'
import { lockSubjects } from '@/lib/grades/locks'
import { hebronNow } from './calendar'
import { fail, recordChange, runChange, type Confirmed, type Op } from './change'
import { lastAction, movesTo, offeringIds, planUndo, saveClosing, type UndoPlan } from './corrections'
import { clashWarnings } from './lecture-clashes'
import type { EnrollmentState, StudentState } from './state'
import { groupWarnings } from './warnings'

/**
 * What stays open although the enrollment that its grades came from is open again, for example when the new class has a year
 * result already. It loses these grades (grades 8.7)
 */
function losingGrades(s: StudentState, { reopens, closeEnds }: UndoPlan): string[] {
  const isOpen = (e: EnrollmentState) => !closeEnds.includes(e) && (!e.endedOn || reopens.includes(e))
  const isCut = (e: EnrollmentState): boolean => {
    const old = s.enrollments.find(({ id }) => id === e.transferredFromId)
    return old !== undefined && (isOpen(old) || isCut(old))
  }
  return s.enrollments.filter((e) => isOpen(e) && isCut(e)).map(({ id }) => id)
}

/**
 * 12.1 to 12.7. `gone` has the names of the subjects that did not come back. In the frame of the grades: admin sees
 * W49 to W52, and a final grade that loses a part is not released any more (grades 7.3)
 */
export const undoMembership: Op<{ membershipId: string; undoes?: string } & Confirmed, { gone: string[] }> = (
  ctx,
  { membershipId, confirmed, undoes }
) =>
  runChange<{ gone: string[] }>(ctx, async (c) => {
    if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
    const found = await loadByMembership(c.tx, membershipId)
    const undoneActionId = found && lastAction(found.membership)
    // The page showed another last action: someone has changed the membership since then
    if (!undoneActionId || (undoes && undoes !== undoneActionId)) return fail('academics.staleData')
    const { student, membership: m } = found
    const movedAway = await rows.findMovedAway(c.tx, undoneActionId, membershipId)
    const plan = planUndo(student, m, movedAway, c.today)
    if ('error' in plan) return { success: false, ...plan }
    const { opens, reopens, movesBack, gone } = plan
    const [clashes] = await clashWarnings(c.tx, [plan.takes], hebronNow(c.now))
    const enrollmentIds = losingGrades(student, plan)
    await lockSubjects(c, { offeringIds: await offeringsOf(c.tx, enrollmentIds) })

    const actionId = randomUUID()
    let transferred: Awaited<ReturnType<typeof saveClosing>> = []
    return withGradeEffects<{ gone: string[] }>(c, { enrollmentIds }, {
      groups: groupWarnings(student, [...plan.warnings, ...clashes]),
      confirmed,
      log: (groups) => recordChange(c, [
        {
          action: 'class_student_restored',
          details: {
            actionId, studentId: student.id, classId: m.class.id, membershipId, date: c.today, undoneActionId,
            old: { endedOn: m.endedOn, endKind: m.endKind, mistake: m.mistakeActionId !== null },
            restored: offeringIds(reopens), movedBack: offeringIds(movesBack), notRestored: offeringIds(gone),
            warnings: confirmedFor(groups, student.id),
          },
        },
        ...transferred,
      ]),
    }, async () => {
      await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id }], c)
      transferred = await saveClosing(c, student, m, plan, actionId)
      await rows.reopenMembership(c.tx, membershipId, {
        undo: m.mistakeActionId ? 'MISTAKE' : 'END',
        openedAt: opens ? c.now : undefined,
      })
      await rows.reopenEnrollments(c.tx, [...reopens, ...movesBack].map((e) => e.id))
      await rows.renewTransfers(c.tx, reopens.map((e) => e.id))
      await rows.moveEnrollments(c.tx, movesTo(m, movesBack, c.today, actionId), c.now)
      return { success: true, data: { gone: [...new Set(gone.map((e) => e.offering.subject))] } }
    })
  })
