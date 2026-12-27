import { runChange, type Change, type ChangeContext } from '@/lib/academics/change'
import { hebronDay } from '@/lib/academics/calendar'
import { recordYearResultIn } from '@/lib/academics/corrections'
import { placeStudentIn } from '@/lib/academics/main-membership'
import { latestMain } from '@/lib/academics/rules'
import { loadClasses, loadStudents } from '@/lib/academics/state'
import type { WarningGroup } from '@/lib/academics/warnings'
import { loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { db } from '@/lib/db'
import type { MessageKey } from '@/lib/i18n'
import { logUnexpectedError } from '@/lib/security/log-error'
import { mainSituation, subjectOnlyChanges } from './situation'

/** Why a student waits after 10.2. Nothing of it is stored: the lists calculate it again (10.3, 10.6) */
export type Stopped = { reason: 'NO_CLASS' | 'WARNINGS' | 'OWN_PLACEMENT' | 'BY_HAND' | 'MISTAKE' | 'ERROR'; warnings?: WarningGroup[]; error?: MessageKey }

/** 10.12: every student alone. A failure is written to the log with the ID only, and the student is on the list of 10.6 */
export async function settleStudents(ids: string[], clock: () => Date): Promise<void> {
  let todo: string[] = []
  try { todo = await withSomethingToDo(ids, clock()) } catch (error) { logUnexpectedError('Automatic year results failed', error) }
  for (const id of todo) {
    try {
      const passed = await settleResults(id, clock)
      if (passed) await placeAutomatically(id, clock)
    } catch (error) { logUnexpectedError(`Automatic year result failed for student ${id}`, error) }
  }
}
/**
 * After most releases nobody moves, so one read without a lock finds the few students first. The transaction checks each one again.
 * A change that this read does not see yet starts its own check after its commit
 */
async function withSomethingToDo(ids: string[], now: Date): Promise<string[]> {
  const found: string[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200), states = await loadStudents(db, part), facts = Map.groupBy(await loadStudentFacts(db, part, now), (f) => f.studentId)
    const byHand = await resultsByHand(db, part)
    found.push(...part.filter((id) => {
      const s = states.get(id), mine = facts.get(id) ?? []
      return s && (mainSituation(s, mine, hebronDay(now)).state === 'PASSED' || subjectOnlyChanges(s, mine, byHand).length > 0)
    }))
  }
  return found.toSorted()
}
/** Results that admin recorded. An automatic change never touches them (10.11) */
export const resultsByHand = async (tx: Change['tx'], studentIds: string[]) => new Set((await tx.classMembership.findMany({
  where: { studentId: { in: studentIds }, resultAction: { recordedById: { not: null } } }, select: { id: true },
})).map((m) => m.id))
const automatic = (clock: () => Date): ChangeContext => ({ actor: 'automatic', ipAddress: null, clock })

/**
 * Lock order: the structure (runChange), then the subjects of the student. No change of a grade waits for the structure while it holds a subject,
 * so there is no circle. FOR SHARE: two students of the same subject do not wait for each other, only for a change of a grade
 */
async function load(c: Change, studentId: string) {
  await c.tx.$queryRaw`SELECT 1 FROM subjects WHERE id IN (SELECT o.subject_id FROM enrollments e JOIN offerings o ON o.id = e.offering_id WHERE e.student_id = ${studentId}::uuid) ORDER BY id FOR SHARE`
  c.now = c.clock(); c.today = hebronDay(c.now)
  const s = (await loadStudents(c.tx, [studentId])).get(studentId)
  return s && { s, facts: await loadStudentFacts(c.tx, [studentId], c.now) }
}

/** 10.1 and 10.11. True: the main class got the result ناجح now */
export async function settleResults(studentId: string, clock: () => Date): Promise<boolean> {
  const outcome = await runChange<boolean>(automatic(clock), async (c) => {
    const found = await load(c, studentId)
    if (!found) return { success: true, data: false }
    const { s, facts } = found
    for (const x of subjectOnlyChanges(s, facts, await resultsByHand(c.tx, [studentId]))) {
      const saved = await recordYearResultIn(c, { membershipId: x.membershipId, result: x.to, confirmed: [] })
      if (!saved.success) return saved
    }
    const main = mainSituation(s, facts, c.today)
    if (main.state !== 'PASSED') return { success: true, data: false }
    const saved = await recordYearResultIn(c, { membershipId: main.membership.id, result: 'PASSED', confirmed: [] })
    return saved.success ? { success: true, data: true } : saved
  })
  if (!outcome.success) throw new Error('error' in outcome ? outcome.error : `Stopped by ${outcome.warnings.flatMap((g) => g.warnings.map((w) => w.code)).join(' ')}`)
  return outcome.data
}

/** 10.2 to 10.5. Also for "إعادة المحاولة", a passed year 3 recitation, a new next class and a reactivated account. Null: placed */
export async function placeAutomatically(studentId: string, clock: () => Date): Promise<Stopped | null> {
  let stopped: Stopped | null = null
  const outcome = await runChange<unknown>(automatic(clock), async (c) => {
    const found = await load(c, studentId), old = found && latestMain(found.s)
    const no = (reason: Stopped['reason']) => { stopped = { reason }; return { success: true as const, data: null } }
    if (!old || old.result !== 'PASSED' || old.class.studyYear > 3) return no('NO_CLASS')
    const { nextClassId, resultAction } = await c.tx.classMembership.findUniqueOrThrow({ where: { id: old.id }, select: { resultAction: { select: { recordedById: true } }, class: { select: { nextClassId: true } } } }).then((m) => ({ nextClassId: m.class.nextClassId, resultAction: m.resultAction }))
    if (resultAction?.recordedById) return no('BY_HAND')
    const next = nextClassId && (await loadClasses(c.tx, [nextClassId])).get(nextClassId)
    if (!next) return no('NO_CLASS')
    if (found.s.memberships.some((m) => m.class.id === next.id && m.mistakeActionId)) return no('MISTAKE')
    const offerings = next.links.filter((l) => !l.removedAt).map((l) => l.offering)
    const taken = new Set(found.s.enrollments.filter((e) => !e.endedOn).map((e) => e.offering.subjectId))
    if (offerings.some((o) => taken.has(o.subjectId))) return no('OWN_PLACEMENT') // As placeStudents() (AS 15.12)
    return placeStudentIn(c, { membershipId: old.id, classId: next.id, offeringIds: offerings.map((o) => o.id), singles: [], confirmed: [] })
  })
  if (outcome.success) return stopped
  return 'warnings' in outcome ? { reason: 'WARNINGS', warnings: outcome.warnings } : { reason: 'ERROR', error: outcome.error }
}
