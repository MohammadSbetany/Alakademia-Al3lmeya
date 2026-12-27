import type { Prisma } from '@/generated/prisma/client'
import { hebronDay, type Day } from '@/lib/academics/calendar'
import { DONE, fail, runChange, type Change, type ChangeContext, type Op, type Outcome } from '@/lib/academics/change'
import { placeStudentIn, planPlacement, waitingStudyYear, type Placement } from '@/lib/academics/main-membership'
import { countingOfferings, fitsAsNextClass, latestMain } from '@/lib/academics/rules'
import type { StudentState } from '@/lib/academics/state'
import { unconfirmed, type WarningGroup } from '@/lib/academics/warnings'
import { recordYearResultIn } from '@/lib/academics/year-results'
import { db } from '@/lib/db'
import { findNextClassId } from '@/lib/db/queries/academic-changes'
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
 * and moves the students up who passed (10.2). Each student alone (10.12):
 * a failure stops neither the others nor the change. The log has only the ID, and the list of 10.6 shows the student
 */
export async function settleStudents(studentIds: string[], clock: () => Date): Promise<void> {
  for (const id of await withSomethingToDo([...new Set(studentIds)], clock())) {
    await alone(id, async () => {
      const outcome = await settleResults(id, clock)
      if (!outcome.success) logStopped(id, outcome)
      else if (outcome.data) await place(id, clock)
    })
  }
}

/** 10.4: tries the move again for students who may wait for it, for example after a passed year 3 recitation */
export async function placeWaiting(studentIds: string[], clock: () => Date): Promise<void> {
  for (const id of [...new Set(studentIds)].sort()) await alone(id, () => place(id, clock))
}

/** A reason that admin can see on the waiting list is no failure */
async function place(studentId: string, clock: () => Date): Promise<void> {
  const stopped = await placeAutomatically(studentId, clock)
  if (stopped?.reason === 'ERROR') logStopped(studentId, { success: false, error: stopped.error ?? 'auth.busy' })
}

async function alone(studentId: string, work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    logFailure(studentId, error)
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

/** 10.1 and 10.11, in one transaction. True: the main class got the result now, so the student can move up */
export function settleResults(studentId: string, clock: () => Date): Promise<Outcome<boolean>> {
  return runChange<boolean>(automatic(clock), async (c: Change) => {
    await lockSubjectsOf(c, studentId)
    const s = (await loadStudents(c.tx, [studentId])).get(studentId)
    if (!s) return fail('academics.staleData')
    const facts = await loadStudentFacts(c.tx, [studentId], c.now)

    for (const { membershipId, to } of subjectOnlyChanges(s, facts, await resultsByHand(c.tx, [studentId]))) {
      const memberships: [{ id: string }] = [{ id: membershipId }]
      const saved = await recordYearResultIn(c, to ? { memberships, result: to, confirmed: [] } : { memberships, result: null, confirmed: [] })
      if (!saved.success) return saved
    }
    const main = mainSituation(s, facts, c.today)
    if (main.state !== 'PASSED') return { success: true, data: false }
    const saved = await recordYearResultIn(c, { memberships: [{ id: main.membership.id }], result: 'PASSED', confirmed: [] })
    return saved.success ? { success: true, data: true } : saved
  })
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

/** Null: this student does not wait after a passed year, for example because of a new class, year 4 or no result */
async function planMove(tx: Prisma.TransactionClient, s: StudentState): Promise<Placement | Stopped | null> {
  const old = latestMain(s)
  if (!old || old.result !== 'PASSED' || !waitingStudyYear(s, old)) return null
  if ((await resultsByHand(tx, [s.id])).has(old.id)) return { reason: 'BY_HAND' }
  const nextId = await findNextClassId(tx, old.class.id)
  const next = nextId ? (await loadClasses(tx, [nextId])).get(nextId) : undefined
  if (!next || !fitsAsNextClass(old.class, next)) return { reason: 'NO_CLASS' }
  if (s.memberships.some((m) => m.class.id === next.id && m.mistakeActionId)) return { reason: 'MISTAKE' }
  const offerings = next.links.filter((link) => !link.removedAt).map((link) => link.offering)
  const taken = new Set(countingOfferings(s).map((o) => o.subjectId))
  if (offerings.some((o) => taken.has(o.subjectId))) return { reason: 'OWN_PLACEMENT' }
  return { membershipId: old.id, classId: next.id, offeringIds: offerings.map((o) => o.id), singles: [] }
}

/**
 * Places a student who passed automatically in the next class, with all its subjects. Null: placed, or the student does not wait.
 * It reads no grade, because the result does not change any more (7.8), so it needs no lock of a subject
 */
export async function placeAutomatically(studentId: string, clock: () => Date): Promise<Stopped | null> {
  const outcome = await runChange<Stopped | null>(automatic(clock), async (c) => {
    const s = (await loadStudents(c.tx, [studentId])).get(studentId)
    const move = s ? await planMove(c.tx, s) : null
    if (!move || 'reason' in move) return { success: true, data: move }
    const placed = await placeStudentIn(c, { ...move, confirmed: [] })
    return placed.success ? { success: true, data: null } : placed
  })
  if (outcome.success) return outcome.data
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
  const found = new Map<string, Stopped>()
  for (const [id, s] of await loadStudents(tx, studentIds)) {
    const move = await planMove(tx, s)
    if (!move) continue
    if ('reason' in move) {
      found.set(id, move)
      continue
    }
    const planned = await planPlacement(tx, move, today)
    if ('error' in planned) {
      found.set(id, { reason: 'ERROR', error: planned.error })
      continue
    }
    const warnings = unconfirmed(planned.groups, [], true) // Those of an automatic change
    found.set(id, warnings ? { reason: 'WARNINGS', warnings } : { reason: 'ERROR' })
  }
  return found
}
