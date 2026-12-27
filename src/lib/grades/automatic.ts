import { hebronDay } from '@/lib/academics/calendar'
import { fail, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { recordYearResultIn } from '@/lib/academics/year-results'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { resultsByHand } from '@/lib/db/queries/grade-changes'
import { loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { logUnexpectedError } from '@/lib/security'
import { lockSubjectsOf } from './locks'
import { mainSituation, subjectOnlyChanges } from './situation'

// Year results that follow from the grades (Requirement 10). Everything in here runs in its own transactions, after the commit
// of the change that made them possible. No Server Action calls it directly

/** These changes have no user. A change that waits for another one never holds a subject (AS §6.1) */
const automatic = (clock: () => Date): ChangeContext => ({ actor: 'automatic', ipAddress: null, clock })

/**
 * After the commit of a change of grades: records the year results that follow from them. Each student alone (10.12):
 * a failure stops neither the others nor the change. The log has only the ID, and the list of 10.6 shows the student
 */
export async function settleStudents(studentIds: string[], clock: () => Date): Promise<void> {
  for (const id of await withSomethingToDo([...new Set(studentIds)], clock())) {
    await alone(id, async () => {
      const outcome = await settleResults(id, clock)
      if (!outcome.success) logStopped(id, outcome)
    })
  }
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
