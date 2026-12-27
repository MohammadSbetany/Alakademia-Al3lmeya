import type { Prisma, RecitationResult } from '@/generated/prisma/client'
import * as queries from '@/lib/db/queries/academic-state'
import { hebronDay, type Day } from './calendar'
import { isId } from './input'
import { fitsAsNextClass, latestMain } from './rules'
import type { ClassLink, ClassState, MembershipState, MoveState, OfferingState, StudentState } from './state'

// What a person may use, for this spec and the later ones. The callers take the teacher or student from the
// session (20.8), and check the role. An ID that is wrong, or no ID at all, gives the same answer as a forbidden one.

type Tx = Prisma.TransactionClient

/** The table of 21.7. LEFT: nothing that was added after `endedOn`. NONE: never a member, or only by mistake */
export type Access = { status: 'CURRENT' | 'FINISHED' | 'NONE' } | { status: 'LEFT'; endedOn: Day }

type Period = { endedOn: Day | null; finished: boolean }

/** The best of several times: the order of the table, and of those that ended the latest one */
function best(periods: Period[]): Access {
  // A leaving stays a leaving, also with a later result (14.8)
  if (periods.some((p) => !p.endedOn && !p.finished)) return { status: 'CURRENT' }
  if (periods.some((p) => !p.endedOn)) return { status: 'FINISHED' }
  const endedOn = periods.map((p) => p.endedOn!).sort().at(-1)
  return endedOn ? { status: 'LEFT', endedOn } : { status: 'NONE' }
}

export const classAccess = async (tx: Tx, studentId: string, classId: string): Promise<Access> =>
  best(isId(studentId) && isId(classId) ? await queries.findClassPeriods(tx, studentId, classId) : [])

/** Follows the enrollment. The time with an earlier class counts too, also if the later class was a mistake */
export const offeringAccess = async (tx: Tx, studentId: string, offeringId: string): Promise<Access> =>
  best(isId(studentId) && isId(offeringId) ? await queries.findOfferingPeriods(tx, studentId, offeringId) : [])

/** Null without an open assignment of this teacher (6.8, 20.5) */
export const taughtOffering = async (tx: Tx, teacherId: string, offeringId: string): Promise<OfferingState | null> =>
  isId(teacherId) && isId(offeringId) ? queries.findTaughtOffering(tx, teacherId, offeringId) : null

/** 16.5: the student has an enrollment that did not end early, where the teacher has an open assignment */
export const teachesStudent = async (tx: Tx, teacherId: string, studentId: string): Promise<boolean> =>
  isId(teacherId) && isId(studentId) && queries.hasTaughtEnrollment(tx, teacherId, studentId)

/**
 * Every subject that the teacher was ever assigned to, with the academic year of the offering, each pair once.
 * Also from ended assignments: a teacher keeps the books of these subjects. No other access follows from it.
 */
export const taughtSubjects = (tx: Tx, teacherId: string): Promise<{ subjectId: string; academicYearId: string }[]> =>
  queries.findTaughtSubjects(tx, teacherId)

/** The result in use (16.8). Null: no entry */
export async function year3Result(tx: Tx, studentId: string): Promise<RecitationResult | null> {
  if (!isId(studentId)) return null
  const [entry] = await queries.findRecitationsInUse(tx, [studentId])
  return entry?.result ?? null
}

export type WaitingReason = 'recitation' | 'nextClass' | 'inactive' | 'chooseClass'

/**
 * 15.2: every reason why the student waits for a new class. The texts are in `academics.waiting`.
 * `nextClass` is the one of the old class. One that does not fit any more counts as not set (15.3).
 */
export function waitingReasons(s: StudentState, nextClass: Pick<ClassState, 'studyYear' | 'year'> | null): WaitingReason[] {
  const old = latestMain(s)
  const reasons: WaitingReason[] = []
  if (old?.result === 'PASSED') {
    if (old.class.studyYear === 2 && !s.year3Passed) reasons.push('recitation')
    if (!nextClass || !fitsAsNextClass(old.class, nextClass)) reasons.push('nextClass')
  }
  if (!s.active) reasons.push('inactive')
  return reasons.length > 0 ? reasons : ['chooseClass']
}

export type StudentSubject = {
  classId: string
  subjectId: string
  /** False: a subject of the class that the student did not take */
  enrolled: boolean
}

/** The subject was in the class at some time of the membership. The same comparison as for subjects left out */
function wasThere({ addedAt, removedAt }: ClassLink, m: MembershipState): boolean {
  if (removedAt && removedAt <= m.createdAt) return false
  if (m.endedOn) return hebronDay(addedAt) <= m.endedOn
  return !m.resultAt || addedAt <= m.resultAt
}

/**
 * Every subject that stays connected to a class of the student, also after it was removed there (21.8), for the
 * books. `moves` are from loadMoves(). A class that was a mistake is not in the result.
 */
export function subjectsByClass(s: StudentState, moves: MoveState[]): StudentSubject[] {
  const found = new Map<string, StudentSubject>()
  const add = (classId: string, subjectId: string, enrolled: boolean) => {
    const key = `${classId} ${subjectId}`
    if (enrolled || !found.has(key)) found.set(key, { classId, subjectId, enrolled })
  }
  for (const m of s.memberships) {
    if (m.mistakeActionId) continue
    const moved = new Set(moves.filter((x) => x.fromMembershipId === m.id).map((x) => x.enrollmentId))
    for (const e of s.enrollments) {
      if (e.membershipId === m.id || moved.has(e.id)) add(m.class.id, e.offering.subjectId, true)
    }
    if (m.kind !== 'MAIN') continue
    for (const link of m.class.links) if (wasThere(link, m)) add(m.class.id, link.offering.subjectId, false)
  }
  return [...found.values()]
}
