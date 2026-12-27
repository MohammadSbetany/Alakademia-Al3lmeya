import type { ExamType, Semester } from '@/generated/prisma/enums'
import { decimal } from '@/lib/grades/fraction'
import { ACTIVITIES, type Decision, type EnrollmentFact, type ResultFact } from '@/lib/grades/subject'

// The facts of one enrollment, written short: [points, highest points]

type Points = [string, string]
export type ExamCase = {
  id?: string; type?: ExamType; name?: string; share?: string; published?: boolean; released?: boolean; endDay?: string | null
  /** 0: nothing was submitted */
  result?: Points | 0 | 'RUNNING'
  /** False: an own makeup exam hides the result */
  visible?: boolean
  attemptId?: string
  admin?: Points | 'removed'; used?: Points | 0; kept?: Points; usedMovedFrom?: string
}
export type Case = Partial<Pick<EnrollmentFact, 'id' | 'startedOn' | 'endedOn' | 'mistake' | 'transferredTo' | 'openMakeups' | 'membershipId' | 'studentId' | 'className' | 'createdAt'>> & {
  exams?: ExamCase[]; share?: string; activities?: Points; released?: boolean; from?: EnrollmentFact; passMark?: number
  offering?: string; subject?: string; semester?: Semester; yearId?: string; yearStart?: string
}
const f = decimal
const DAY = new Date('2027-01-20T10:00:00Z')

export function buildFact(c: Case = {}): EnrollmentFact {
  const exams = (c.exams ?? []).map((x, i) => {
    const type = x.type ?? (['MIDTERM', 'FINAL', 'ADDITIONAL'] as const)[Math.min(i, 2)]
    return { type, id: x.id ?? type, released: x.result !== undefined && x.result !== 'RUNNING', visible: true, ...x }
  })
  const decisions = (kind: 'USED' | 'KEPT', pick: (x: (typeof exams)[number]) => Points | 0 | undefined) => new Map(exams.flatMap((x): [string, Decision][] => {
    const p = pick(x)
    return p === undefined ? [] : [[x.id, {
      kind, points: f(p ? p[0] : '0'), total: f(p ? p[1] : '20'), number: 1, movedFromId: x.usedMovedFrom ?? null,
      attemptId: p && !x.usedMovedFrom ? x.attemptId ?? `a-${x.id}` : null,
    }]]
  }))
  const entry = (p: Points | 'removed') => ({
    value: p === 'removed' ? null : f(p[0]), outOf: p === 'removed' ? f('20') : f(p[1]), savedAt: DAY, savedById: 'someone', number: 1,
  })
  const result = (x: (typeof exams)[number]): ResultFact => ({
    kind: x.result === 'RUNNING' ? 'RUNNING' : x.result ? 'RESULT' : 'NO_SUBMISSION', visible: x.released && x.visible,
    attemptId: x.result ? x.attemptId ?? `a-${x.id}` : null,
    points: Array.isArray(x.result) ? f(x.result[0]) : null, total: f(Array.isArray(x.result) ? x.result[1] : '20'),
  })
  return {
    id: c.id ?? 'e', studentId: c.studentId ?? 's', membershipId: c.membershipId ?? 'm', classId: 'c', className: c.className ?? 'A',
    startedOn: c.startedOn ?? '2026-09-01', endedOn: c.endedOn ?? null, endKind: null, mistake: c.mistake ?? false, createdAt: c.createdAt ?? DAY,
    transferredFrom: c.from ?? null, transferredTo: c.transferredTo ?? false,
    offering: {
      id: c.offering ?? 'o', subjectId: c.subject ?? 'x', subject: c.subject ?? 'x', semester: c.semester ?? 'FIRST', yearId: c.yearId ?? 'y', yearName: '2026-2027',
      yearStart: c.yearStart ?? '2026-09-01', semesterEnd: '2027-01-15', passMark: c.passMark ?? 60, activities: f(c.share ?? '20'),
      exams: exams.map((x) => ({
        id: x.id, type: x.type, name: x.name ?? null, percentage: f(x.share ?? '40'), published: x.published ?? true, released: x.released,
        endDay: x.endDay === undefined ? '2026-11-10' : x.endDay,
      })),
    },
    entered: new Map([
      ...(c.activities ? [[ACTIVITIES, entry(c.activities)] as const] : []),
      ...exams.flatMap((x) => (x.admin ? [[x.id, entry(x.admin)] as const] : [])),
    ]),
    used: decisions('USED', (x) => x.used), kept: decisions('KEPT', (x) => x.kept),
    results: new Map(exams.map((x) => [x.id, result(x)])), releasedAt: c.released ? DAY : null,
    openMakeups: c.openMakeups ?? [],
  }
}
