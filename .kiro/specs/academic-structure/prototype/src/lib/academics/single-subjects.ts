import { randomUUID } from 'node:crypto'
import { toColumn } from './calendar'
import { fail, runChange, type ChangeContext, type Outcome } from './change'
import { audit } from './main-membership'
import { countedYear, isOpen, semesterEnded, subjectWarnings } from './rules'
import { loadClasses, loadStudents } from './state'
import { groupWarnings, unconfirmed, type Warning } from './warnings'

/** 8.1 to 8.9, 10.2 to 10.5 */
export function enrollInSubject(
  ctx: ChangeContext,
  input: { studentId: string; offeringId: string; classId: string; countedStudyYear?: number; confirmed: string[] }
): Promise<Outcome<{ enrollmentId: string }>> {
  return runChange(ctx, async (c) => {
    const student = (await loadStudents(c.tx, [input.studentId])).get(input.studentId)
    const cls = (await loadClasses(c.tx, [input.classId])).get(input.classId)
    if (!student || !cls) return fail('academics.staleData')
    if (student.role !== 'STUDENT') return fail('academics.notStudent')
    const offering = cls.links.find((l) => !l.removedAt && l.offering.id === input.offeringId)?.offering
    if (!offering) return fail('academics.classRequired', 'classId')
    const counted = student.enrollments.filter((e) => !e.endedOn).map((e) => e.offering)
    if (counted.some((o) => o.id === offering.id)) return fail('academics.alreadyInOffering')
    const open = student.memberships.filter((m) => m.class.id === cls.id && isOpen(m))
    const membership = open.find((m) => m.kind === 'MAIN') ?? open[0]
    const rule = countedYear(
      student, offering, { classId: cls.id, studyYear: cls.studyYear, kind: membership?.kind ?? 'SUBJECT_ONLY' }, c.today)
    const year = input.countedStudyYear ?? rule?.year
    if (!year) return fail('academics.studyYearRequired', 'countedStudyYear')

    const warnings: Warning[] = subjectWarnings(counted, [...counted, offering], [offering])
    if (semesterEnded(offering, c.today)) warnings.push({ code: 'W4', params: { subject: offering.subject } })
    if (!student.active) warnings.push({ code: 'W9', params: {} })
    if (rule && rule.year !== year) warnings.push({ code: 'W18', params: { studyYear: rule.year } })
    const stop = unconfirmed(groupWarnings({ id: student.id, name: student.name }, warnings), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const actionId = randomUUID()
    const enrollmentId = randomUUID()
    const start = { studentId: student.id, startedOn: toColumn(c.today), startActionId: actionId }
    await c.tx.studentAction.create({
      data: { id: actionId, studentId: student.id, recordedById: c.actorId, createdAt: c.now },
    })
    const membershipId = membership?.id ?? (await c.tx.classMembership.create({
      data: { ...start, classId: cls.id, kind: 'SUBJECT_ONLY', openedAt: c.now },
    })).id
    await c.tx.enrollment.create({
      data: {
        ...start, id: enrollmentId, membershipId, offeringId: offering.id, countedStudyYear: year,
        countedYearSource: rule?.year === year ? rule.source : 'ADMIN',
      },
    })
    await audit(c, [{
      action: 'enrollment_created',
      details: {
        actionId, studentId: student.id, classId: cls.id, offeringId: offering.id, enrollmentId,
        countedStudyYear: year, date: c.today, warnings,
      },
    }])
    return { success: true, data: { enrollmentId } }
  })
}
