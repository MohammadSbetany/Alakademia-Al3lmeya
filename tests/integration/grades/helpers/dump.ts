import { db } from '@/lib/db'
import { hebronDay } from '@/lib/academics/calendar'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { loadStudentFacts } from '@/lib/db/queries/grade-facts'
import {
  gradeText,
  keyOf,
  mainSituation,
  pendingResults,
  studentGrades,
  subjectGrade,
  subjectOnlyResult,
  whole,
  type Fraction,
} from '@/lib/grades'

const k = (f: Fraction | null) => f && keyOf(f)
/** Everything that Requirements 3, 5, 8, 9 and 10 calculate */
export async function dump(students: string[], now: Date) {
  const states = await loadStudents(db, students),
    facts = await loadStudentFacts(db, students, now),
    today = hebronDay(now)
  const mine = Map.groupBy(facts, (f) => f.studentId)
  return Object.fromEntries(
    students.map((id) => {
      const s = states.get(id)!,
        own = mine.get(id) ?? [],
        g = studentGrades(s, own, today),
        m = mainSituation(s, own, today)
      return [
        id,
        {
          enrollments: Object.fromEntries(
            own.map((e) => {
              const x = subjectGrade(e)
              return [
                e.id,
                {
                  parts: Object.fromEntries(
                    x.parts.map((p) => [p.key, p.grade && [p.grade.source, k(p.worth), p.grade.shown, p.grade.missing]])
                  ),
                  value: k(x.value),
                  of: k(x.of),
                  total: k(x.total),
                  complete: x.complete,
                  final: x.final,
                  passed: x.passed,
                  text: gradeText(x.value, x.complete ? x.total : x.of, x.final ? e.offering.passMark : null),
                  pending: pendingResults(e)
                    .map((p) => [p.part.key, p.result.source, keyOf(p.result.points), keyOf(p.result.total)])
                    .sort(),
                },
              ]
            })
          ),
          years: g.years.map((y) => ({
            year: y.studyYear,
            finished: y.finished,
            value: k(y.value),
            only: y.onlySemester,
            text: y.value && gradeText(y.value, whole(100)),
            semesters: y.semesters.map((x) => ({
              semester: x.semester,
              count: x.count,
              total: x.total,
              value: k(x.value),
              counting: x.subjects.map((r) => `${r.subjectId} ${r.counting?.fact.id ?? '-'}`).sort(),
            })),
          })),
          overall: k(g.overall),
          situation: m.state,
          failed: m.state === 'WAITS' ? m.failed.map((f) => f.fact.id).sort() : [],
          singles: Object.fromEntries(
            s.memberships.filter((x) => x.kind === 'SUBJECT_ONLY').map((x) => [x.id, subjectOnlyResult(own, x.id)])
          ),
        },
      ]
    })
  )
}
