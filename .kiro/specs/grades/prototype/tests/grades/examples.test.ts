import { expect, it } from 'vitest'
import { gradeText, readNumber } from '@/lib/grades/display'
import { average, decimal, type Fraction } from '@/lib/grades/fraction'
import { studentSubject } from '@/lib/grades/student-view'
import { teacherRow } from '@/lib/grades/staff-view'
import { ACTIVITIES, subjectGrade, type EnrollmentFact, type ResultFact } from '@/lib/grades/subject'

const f = decimal
type Case = { shares: [string, string, string]; midterm?: [string, string] | 0; final?: [string, string] | 0; activities?: [string, string]; released?: boolean; from?: EnrollmentFact; started?: string }
const fact = ({ shares, midterm, final, activities, released = true, from, started = '2026-09-01' }: Case): EnrollmentFact => {
  const result = (r: [string, string] | 0 | undefined): ResultFact => r === undefined ? { kind: 'NO_SUBMISSION', attemptId: null, points: null, total: f('20'), visible: false }
    : r === 0 ? { kind: 'NO_SUBMISSION', attemptId: null, points: null, total: f('20'), visible: true } : { kind: 'RESULT', attemptId: 'a', points: f(r[0]), total: f(r[1]), visible: true }
  const exam = (id: string, type: 'MIDTERM' | 'FINAL', p: string, r: unknown) => ({ id, type, name: null, percentage: f(p), published: true, released: r !== undefined, endDay: '2026-11-10' })
  return {
    id: 'e', studentId: 's', membershipId: 'm', classId: 'c', className: 'أ', startedOn: started, endedOn: null, endKind: null, mistake: false, createdAt: new Date(), transferredFrom: from ?? null, transferredTo: false,
    offering: { id: 'o', subjectId: 'x', subject: 'فقه', semester: 'FIRST', yearId: 'y', yearStart: '2026-09-01', semesterEnd: '2027-01-15', passMark: 60, activities: f(shares[2]), exams: [exam('1', 'MIDTERM', shares[0], midterm), exam('2', 'FINAL', shares[1], final)] },
    entered: new Map(activities ? [[ACTIVITIES, { value: f(activities[0]), outOf: f(activities[1]), savedAt: new Date(), savedById: 'x', number: 1 }]] : []),
    used: new Map(), kept: new Map(), results: new Map([['1', result(midterm)], ['2', result(final)]]), releasedAt: released ? new Date() : null,
  }
}
const shown = (c: Case) => { const v = studentSubject(fact(c)); return v?.state === 'MOVED' || !v ? null : [v.grade, v.passed] }
const base = { midterm: ['17', '20'], final: ['45', '60'], activities: ['17', '20'] } satisfies Partial<Case>

it('the examples of 5.11', () => {
  expect(shown({ ...base, shares: ['40', '40', '20'] })).toEqual(['81', true])
  expect(shown({ ...base, shares: ['30', '50', '20'] })).toEqual(['80', true])
  expect(shown({ ...base, shares: ['40', '40', '10'] })).toEqual(['72.5 من 90', true])
  expect(shown({ shares: ['40', '40', '20'], midterm: ['10', '30'], final: ['20', '30'], activities: ['20', '20'] })).toEqual(['60', true])
  expect(shown({ shares: ['40', '40', '20'], midterm: ['10', '20'], final: ['10', '20'], activities: ['19.96', '20'] })).toEqual(['59.9', false])
  const six: Case = { ...base, final: undefined, shares: ['40', '40', '20'], released: false }
  expect(shown(six)).toEqual(['علامة جزئية: 34 من 40 حتى الآن', null])
  expect(teacherRow(fact(six)).grade).toBe('علامة جزئية: 51 من 60 حتى الآن')
  expect(shown({ ...base, final: 0, shares: ['40', '40', '20'] })).toEqual(['51', false])
  const old = { ...fact({ ...base, final: undefined, activities: undefined, shares: ['40', '40', '20'], released: false }), endedOn: '2026-12-01' }
  expect(shown({ shares: ['30', '50', '20'], from: old, started: '2026-12-01', released: false })).toEqual(['علامة جزئية: 25.5 من 30 حتى الآن', null])
  const t = (x: Fraction | null) => gradeText(x!, f('100')), avg = (...x: string[]) => average(x.map(f))!
  const one = avg('85', '75', '91.6')
  expect([t(one), t(average([one, f('80')]))]).toEqual(['83.9', '81.9'])
  expect([t(avg('50', '75', '91.6')), t(avg('75', '75', '91.6'))]).toEqual(['72.2', '80.5'])
  expect([t(avg('85', '75')), t(avg('82', '78'))]).toEqual(['80', '80'])
})
it('limits of the display and of the input', () => {
  const g = (x: string, max: string, pass: number | null = null) => gradeText(f(x), f(max), pass)
  expect([g('99.96', '100'), g('100', '100'), g('99.95', '99.95'), g('39.97', '40'), g('83.95', '100'), g('59.95', '100', 60), g('59.95', '100'), g('0.04', '20')]).toEqual(['99.9', '100', '99.95', '39.9', '84', '59.9', '60', '0'])
  expect(['١٧٫٥', '17,5', ' 017.50 ', '20', '20.01', '17.555', '-1', '1e1', '', '.5', '٣'].map((x) => readNumber(x, '20'))).toEqual(['17.5', '17.5', '17.5', '20', undefined, undefined, undefined, undefined, null, undefined, '3'])
  expect(subjectGrade(fact({ shares: ['0', '0', '0'] })).complete).toBe(false)
})
