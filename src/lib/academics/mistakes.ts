import { randomUUID } from 'node:crypto'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByMembership } from '@/lib/db/queries/academic-state'
import { movedOnFrom, offeringsOf } from '@/lib/db/queries/grade-changes'
import { confirmedFor, withGradeEffects } from '@/lib/grades/effects'
import { lockSubjects } from '@/lib/grades/locks'
import { DONE, fail, recordChange, runChange, type Confirmed, type Op } from './change'
import { hasAcademicRecords } from './records'
import { groupWarnings } from './warnings'

/**
 * 12.7 to 12.9, for every membership without the mark. Completed subjects end too, so they count nowhere (12.12).
 * After a transfer, the class of today loses the grades that came from this one (grades 8.10). So it runs in the frame of
 * the grades: admin sees W49 to W52, and a final grade without its activities is not released any more (grades 7.3)
 */
export const markAddedByMistake: Op<{ membershipId: string } & Confirmed> = (ctx, { membershipId, confirmed }) =>
  runChange(ctx, async (c) => {
    if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
    const found = await loadByMembership(c.tx, membershipId)
    if (!found || found.membership.mistakeActionId) return fail('academics.staleData')
    const { student, membership } = found
    const enrollmentIds = await movedOnFrom(c.tx, membershipId)
    await lockSubjects(c, { offeringIds: await offeringsOf(c.tx, enrollmentIds) })
    const hasRecords = await hasAcademicRecords(c.tx, student.id, membershipId)

    const actionId = randomUUID()
    return withGradeEffects<null>(c, { enrollmentIds }, {
      groups: groupWarnings(student, hasRecords ? [{ code: 'W16', params: {} }] : []),
      confirmed,
      log: (groups) => recordChange(c, [
        {
          action: 'class_student_added_by_mistake',
          details: {
            actionId, studentId: student.id, classId: membership.class.id, membershipId, date: c.today,
            warnings: confirmedFor(groups, student.id),
          },
        },
      ]),
    }, async () => {
      const ends = student.enrollments.filter((e) => e.membershipId === membershipId && !e.endedOn)
      await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id }], c)
      await rows.saveMistake(c.tx, membershipId, actionId)
      await rows.endEnrollments(c.tx, 'MISTAKE', ends.map((e) => ({ id: e.id, endedOn: c.today, actionId })))
      return DONE
    })
  })
