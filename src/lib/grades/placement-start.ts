import type { PlacementPlanData, RepeatOption } from '@/lib/academics'
import { hebronDay } from '@/lib/academics/calendar'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { db } from '@/lib/db'
import { subjectsToRepeat } from './situation'

// Only for the placement page of admin, which has checked the role. Not in '@/lib/academics', because pages of students
// import that, and the facts of the grades hold what a student may not see (14.5)

/** By the ID of each failed subject: the repeat that is chosen at first. Null: not repeated */
export type FailedStarts = Record<string, RepeatOption | null>

/** academic-structure 15.15. Empty for a student who does not stay in the study year */
export async function getFailedStarts(
  studentId: string,
  { result, classId, plan }: { result: 'PASSED' | 'STAYED'; classId: string; plan: PlacementPlanData | null }
): Promise<FailedStarts> {
  if (result !== 'STAYED' || !plan) return {}
  const now = new Date()
  const student = (await loadStudents(db, [studentId])).get(studentId)!
  const failed = subjectsToRepeat(student, await loadStudentFacts(db, [studentId], now), hebronDay(now))
  return Object.fromEntries(
    plan.taken.filter((subject) => failed.has(subject.subjectId)).map((s) => [s.subjectId, startRepeat(s.options, classId)])
  )
}

/** With the new class if it has the subject, else with another class. Never in a semester that has ended, like 7.2 */
function startRepeat(options: RepeatOption[], newClassId: string): RepeatOption | null {
  const open = options.filter((option) => !option.ended)
  return open.find((option) => option.classId === newClassId) ?? open[0] ?? null
}
