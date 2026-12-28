import type { Prisma } from '@/generated/prisma/client'
import { hebronDay, type Day } from '@/lib/academics/calendar'
import { DONE, fail, runChange, type Change, type ChangeContext, type Op, type Outcome } from '@/lib/academics/change'
import { placeStudentsIn, planPlacements, waitingStudyYear, type Placement } from '@/lib/academics/main-membership'
import { countingOfferings, fitsAsNextClass, latestMain } from '@/lib/academics/rules'
import type { ClassState, MembershipState, StudentState } from '@/lib/academics/state'
import { unconfirmed, type WarningGroup } from '@/lib/academics/warnings'
import { recordYearResultIn } from '@/lib/academics/year-results'
import { db } from '@/lib/db'
import { findNextClassIds } from '@/lib/db/queries/academic-changes'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import { resultsByHand } from '@/lib/db/queries/grade-changes'
import { loadStudentFacts } from '@/lib/db/queries/grade-facts'
import type { MessageKey } from '@/lib/i18n'
import { logUnexpectedError } from '@/lib/security'
import { lockSubjectsOf } from './locks'
import { mainSituation, subjectOnlyChanges } from './situation'

// Year results and moves that follow from the grades (Requirement 10). Everything in here runs in its own transactions, after the commit
// of the change that made them possible. Only tryAgain() is for a Server Action

/** These changes have no user. A change that waits for another one never holds a subject (AS §6.1) */
const automatic = (clock: () => Date): ChangeContext => ({ actor: 'automatic', ipAddress: null, clock })

/**
 * After the commit of a change of grades: records the year results that follow from them,
 * and moves the students up who passed (10.2). A failure of one student stops neither the others nor the change (10.12).
 * The log has only the ID, and the list of 10.6 shows the student
 */
export async function settleStudents(studentIds: string[], clock: () => Date): Promise<void> {
  const settle = async (ids: string[]) => {
    const outcome = await settleTogether(ids, clock)
    if (outcome.success) await placeWaiting(outcome.data, clock)
    return outcome
  }
  await inGroups(await withSomethingToDo([...new Set(studentIds)], clock()), settle)
}

/** 10.4: tries the move again for students who may wait for it, for example after a passed year 3 recitation */
export async function placeWaiting(studentIds: string[], clock: () => Date): Promise<void> {
  await inGroups([...new Set(studentIds)].sort(), async (ids) => {
    const outcome = await placeTogether(ids, clock)
    if (!outcome.success) return outcome
    // Another reason is no failure, because admin can see it on the waiting list
    for (const [id, stopped] of outcome.data) {
      if (stopped.reason === 'ERROR') logStopped(id, fail(stopped.error ?? 'auth.busy'))
    }
    return outcome
  })
}

/** One transaction for so many students. Each one alone needed about 100 queries, and all others wait for the lock meanwhile */
const GROUP = 50

/** When a group cannot be saved, nothing of it is. Then each of its students is tried alone, so a failure stays with its student */
async function inGroups(studentIds: string[], work: (ids: string[]) => Promise<Outcome<unknown>>): Promise<void> {
  for (let i = 0; i < studentIds.length; i += GROUP) {
    const group = studentIds.slice(i, i + GROUP)
    if (group.length > 1 && (await work(group).then((x) => x.success, () => false))) continue
    for (const id of group) {
      try {
        const outcome = await work([id])
        if (!outcome.success) logStopped(id, outcome)
      } catch (error) {
        logFailure(id, error)
      }
    }
  }
}
const logFailure = (studentId: string, error: unknown) =>
  logUnexpectedError(`Automatic year result or move failed for student ${studentId}:`, error)
/** An answer instead of an exception. The code is a message key or codes of warnings, never a name */
const logStopped = (studentId: string, outcome: Extract<Outcome<unknown>, { success: false }>) =>
  logFailure(studentId, Object.assign(new Error('stopped'), {
    code: 'error' in outcome ? outcome.error : outcome.warnings.flatMap((g) => g.warnings.map((w) => w.code)).join(' '),
  }))

const PIECE = 200

/**
 * After most releases nobody gets a result, so one read without a lock finds the few students first. The transaction checks
 * each one again. A change that this read does not see yet starts its own check after its commit
 */
async function withSomethingToDo(studentIds: string[], now: Date): Promise<string[]> {
  const found: string[] = []
  for (let i = 0; i < studentIds.length; i += PIECE) {
    const piece = studentIds.slice(i, i + PIECE)
    try {
      const states = await loadStudents(db, piece)
      const facts = Map.groupBy(await loadStudentFacts(db, piece, now), (f) => f.studentId)
      const byHand = await resultsByHand(db, piece)
      found.push(...piece.filter((id) => {
        const [s, own] = [states.get(id), facts.get(id) ?? []]
        return s && (mainSituation(s, own, hebronDay(now)).state === 'PASSED' || subjectOnlyChanges(s, own, byHand).length > 0)
      }))
    } catch {
      found.push(...piece) // One student whose data cannot be read must not stop the others. Each one is tried alone
    }
  }
  return found.sort()
}

/** 10.1 and 10.11 for these students, all of them or none. The answer: whose main class got the result now, so they can move up */
function settleTogether(studentIds: string[], clock: () => Date): Promise<Outcome<string[]>> {
  return runChange<string[]>(automatic(clock), async (c: Change) => {
    await lockSubjectsOf(c, studentIds)
    const states = await loadStudents(c.tx, studentIds)
    if (states.size < studentIds.length) return fail('academics.staleData')
    const facts = Map.groupBy(await loadStudentFacts(c.tx, studentIds, c.now), (f) => f.studentId)
    const byHand = await resultsByHand(c.tx, studentIds)
    const students = studentIds.map((id) => ({ s: states.get(id)!, facts: facts.get(id) ?? [] }))

    // At most one membership of each student at a time, so each audit entry has only its own warnings
    const singles = students.flatMap(({ s, facts }) => subjectOnlyChanges(s, facts, byHand).map((change, i) => ({ ...change, i })))
    for (const some of Map.groupBy(singles, (x) => `${x.i} ${x.to}`).values()) {
      const { to } = some[0]
      const memberships = some.map((x) => ({ id: x.membershipId }))
      if (to) {
        const saved = await recordYearResultIn(c, { memberships, result: to, confirmed: [] })
        if (!saved.success) return saved
        continue
      }
      for (const membership of memberships) {
        const saved = await recordYearResultIn(c, { memberships: [membership], result: null, confirmed: [] })
        if (!saved.success) return saved
      }
    }

    const passed = students.flatMap(({ s, facts }) => {
      const main = mainSituation(s, facts, c.today)
      return main.state === 'PASSED' ? [{ studentId: s.id, id: main.membership.id }] : []
    })
    if (passed.length === 0) return { success: true, data: [] }
    const saved = await recordYearResultIn(c, { memberships: passed.map(({ id }) => ({ id })), result: 'PASSED', confirmed: [] })
    return saved.success ? { success: true, data: passed.map((x) => x.studentId) } : saved
  })
}

/** True: the main class got the result now */
export async function settleResults(studentId: string, clock: () => Date): Promise<Outcome<boolean>> {
  const outcome = await settleTogether([studentId], clock)
  return outcome.success ? { success: true, data: outcome.data.length > 0 } : outcome
}

// ---- The move to the next class (10.2 to 10.5) ----

/**
 * Why a student who passed automatically still waits for a class. Nothing of it is stored: the waiting list asks again (10.3).
 * WARNINGS: they stopped the move. OWN_PLACEMENT: the student took a subject of the next class before (AS 15.12). BY_HAND: admin recorded
 * the result, so admin places the student too. ERROR: without `error`, nothing stops the move now, so the last try failed
 */
export type Stopped =
  | { reason: 'NO_CLASS' | 'OWN_PLACEMENT' | 'MISTAKE' | 'BY_HAND' }
  | { reason: 'WARNINGS'; warnings: WarningGroup[] }
  | { reason: 'ERROR'; error?: MessageKey }

/** Without the students who do not wait after a passed year, for example because of a new class, year 4 or no result */
async function planMoves(tx: Prisma.TransactionClient, studentIds: string[]): Promise<Map<string, Placement | Stopped>> {
  const waiting = [...(await loadStudents(tx, studentIds)).values()].flatMap((s) => {
    const old = latestMain(s)
    return old?.result === 'PASSED' && waitingStudyYear(s, old) ? [{ s, old }] : []
  })
  if (waiting.length === 0) return new Map()
  const byHand = await resultsByHand(tx, waiting.map(({ s }) => s.id))
  const nextIds = await findNextClassIds(tx, [...new Set(waiting.map(({ old }) => old.class.id))])
  const classes = await loadClasses(tx, [...new Set(nextIds.values())])
  return new Map(waiting.map(({ s, old }) =>
    [s.id, byHand.has(old.id) ? { reason: 'BY_HAND' } : planMove(s, old, classes.get(nextIds.get(old.class.id) ?? ''))]
  ))
}

function planMove(s: StudentState, old: MembershipState, next: ClassState | undefined): Placement | Stopped {
  if (!next || !fitsAsNextClass(old.class, next)) return { reason: 'NO_CLASS' }
  if (s.memberships.some((m) => m.class.id === next.id && m.mistakeActionId)) return { reason: 'MISTAKE' }
  const offerings = next.links.filter((link) => !link.removedAt).map((link) => link.offering)
  const taken = new Set(countingOfferings(s).map((o) => o.subjectId))
  if (offerings.some((o) => taken.has(o.subjectId))) return { reason: 'OWN_PLACEMENT' }
  return { membershipId: old.id, classId: next.id, offeringIds: offerings.map((o) => o.id), singles: [] }
}

/** The students who are stopped already, and those who can be planned */
function split(moves: Map<string, Placement | Stopped>) {
  const stopped = new Map<string, Stopped>()
  const ready: { id: string; placement: Placement }[] = []
  for (const [id, move] of moves) {
    if ('reason' in move) stopped.set(id, move)
    else ready.push({ id, placement: move })
  }
  return { stopped, ready }
}

/**
 * Places the students who passed automatically in the next class, with all its subjects. The answer: who still waits, and why.
 * It reads no grade, because the result does not change any more (7.8), so it needs no lock of a subject
 */
function placeTogether(studentIds: string[], clock: () => Date): Promise<Outcome<Map<string, Stopped>>> {
  return runChange<Map<string, Stopped>>(automatic(clock), async (c) => {
    const { stopped, ready } = split(await planMoves(c.tx, studentIds))
    const outcomes = await placeStudentsIn(c, ready.map((x) => x.placement), [])
    for (const [i, outcome] of outcomes.entries()) {
      if (outcome.success) continue
      stopped.set(ready[i].id, 'error' in outcome ? { reason: 'ERROR', error: outcome.error } : { reason: 'WARNINGS', warnings: outcome.warnings })
    }
    return { success: true, data: stopped }
  })
}

/** Null: placed, or the student does not wait */
export async function placeAutomatically(studentId: string, clock: () => Date): Promise<Stopped | null> {
  const outcome = await placeTogether([studentId], clock)
  if (outcome.success) return outcome.data.get(studentId) ?? null
  return 'error' in outcome ? { reason: 'ERROR', error: outcome.error } : { reason: 'WARNINGS', warnings: outcome.warnings }
}

/**
 * "Try again" of admin, on the list of 10.6 and on the waiting list: first the results, then the move. Both stay automatic changes,
 * so the student moves on by itself later too. The answer is why the student still waits. Null: placed, or nothing to place
 */
export const tryAgain: Op<{ studentId: string }, Stopped | null> = async (ctx, { studentId }) => {
  // Its own transaction, because the automatic changes must not start inside of one
  const allowed = await runChange<null>(ctx, async (c) => (c.role === 'ADMIN' ? DONE : fail('auth.actionForbidden')), null)
  if (!allowed.success) return allowed
  const settled = await settleResults(studentId, ctx.clock)
  // The warnings of an automatic change are not for a confirmation
  if (!settled.success) return 'error' in settled ? settled : fail('academics.staleData')
  return { success: true, data: await placeAutomatically(studentId, ctx.clock) }
}

/**
 * 10.3 and AS 15.2, for one page of the waiting list: what stops the move of each of these students, without a change.
 * Students who do not wait are not in the result. Only for pages of admin
 */
export async function stoppedMoves(tx: Prisma.TransactionClient, studentIds: string[], today: Day): Promise<Map<string, Stopped>> {
  const { stopped, ready } = split(await planMoves(tx, studentIds))
  const planned = await planPlacements(tx, ready.map((x) => x.placement), today)
  for (const [i, plan] of planned.entries()) {
    const warnings = 'error' in plan ? null : unconfirmed(plan.groups, [], true) // Those of an automatic change
    if (warnings) stopped.set(ready[i].id, { reason: 'WARNINGS', warnings })
    else stopped.set(ready[i].id, 'error' in plan ? { reason: 'ERROR', error: plan.error } : { reason: 'ERROR' })
  }
  return stopped
}
