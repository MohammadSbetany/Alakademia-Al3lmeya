import { describe, expect, it } from 'vitest'
import { gradeText, hundredths } from '@/lib/grades/display'
import { average, decimal, keyOf, whole, type Fraction } from '@/lib/grades/fraction'
import { gradeInUse, isReady, partsOf, pendingResults, samePoints, subjectGrade, type EnrollmentFact } from '@/lib/grades/subject'
import { buildFact, type Case, type ExamCase } from './build-facts'

const f = decimal
const shown = (c: Case) => {
  const e = buildFact(c), g = subjectGrade(e)
  return [gradeText(g.value, g.complete ? g.total : g.of, g.final ? e.offering.passMark : null), hundredths(g.complete ? g.total : g.of), g.passed]
}
/** Source, exact worth of the part, and whether it is a missing submission */
const part = (e: EnrollmentFact, key = 'MIDTERM') => {
  const p = subjectGrade(e).parts.find((x) => x.key === key)!
  return p.grade && [p.grade.source, keyOf(p.worth!), p.grade.missing]
}
const one = (x: ExamCase, rest: Case = {}) => part(buildFact({ exams: [x], ...rest }))

describe('the examples of 5.11', () => {
  const exams = (midterm: ExamCase['result'], final: ExamCase['result'], shares = ['40', '40']): ExamCase[] => [{ result: midterm, share: shares[0] }, { result: final, share: shares[1] }]
  const first: Case = { exams: exams(['17', '20'], ['45', '60']), activities: ['17', '20'], released: true }

  it.each<[number, Case, string, string, boolean | null]>([
    [1, first, '81', '100', true],
    [2, { ...first, exams: exams(['17', '20'], ['45', '60'], ['30', '50']) }, '80', '100', true],
    [3, { ...first, share: '10' }, '72.5', '90', true],
    [4, { ...first, exams: exams(['10', '30'], ['20', '30']), activities: ['20', '20'] }, '60', '100', true],
    [5, { ...first, exams: exams(['10', '20'], ['10', '20']), activities: ['19.96', '20'] }, '59.9', '100', false],
    [6, { ...first, exams: exams(['17', '20'], undefined), released: false }, '51', '60', null],
    [7, { ...first, exams: exams(['17', '20'], 0) }, '51', '100', false],
    [8, {
      exams: exams(undefined, undefined, ['30', '50']), startedOn: '2026-12-01',
      from: buildFact({ exams: exams(['17', '20'], undefined), endedOn: '2026-12-01', transferredTo: true }),
    }, '25.5', '30', null],
  ])('%i', (_number, c, grade, of, passed) => expect(shown(c)).toEqual([grade, of, passed]))

  it('9 to 12, the averages', () => {
    const avg = (...x: string[]) => average(x.map(f)), text = (x: Fraction | null) => gradeText(x!, whole(100))
    const semester = avg('85', '75', '91.6')!
    expect([text(semester), text(average([semester, f('80')]))]).toEqual(['83.9', '81.9'])
    expect([text(avg('50', '75', '91.6')), text(avg('75', '75', '91.6'))]).toEqual(['72.2', '80.5'])
    expect([text(avg('85', '75')), text(avg('82', '78'))]).toEqual(['80', '80'])
    expect(average([])).toBeNull()
  })
})

describe('the grade in use (3.1 to 3.4)', () => {
  const old = buildFact({ id: 'old', exams: [{ result: ['5', '20'] }], endedOn: '2026-10-01', transferredTo: true })
  const all: ExamCase = { admin: ['8', '10'], result: ['12', '20'] }

  it('takes the first source that exists, in the order of the table', () => {
    const moved: Case = { from: old, startedOn: '2026-10-01' }
    expect(one(all, moved)).toEqual(['ADMIN', '32/1', false])
    expect(one({ ...all, admin: 'removed' }, moved)).toEqual(['RESULT', '24/1', false])
    expect(one({ result: 0 }, moved)).toEqual(['MOVED', '10/1', false])
    expect(one({ result: 0 })).toEqual(['ZERO', '0/1', true])
    expect(one({})).toBeNull()
  })

  it('is the same with 0%, but such a part does not count', () => {
    const e = buildFact({ exams: [{ ...all, share: '0' }, { result: ['20', '20'] }], activities: ['10', '20'] })
    expect(gradeInUse(e, partsOf(e.offering)[0])).toMatchObject({ source: 'ADMIN' })
    const g = subjectGrade(e)
    expect([g.parts.length, keyOf(g.total), keyOf(g.value), g.complete]).toEqual([3, '60/1', '50/1', true])
    expect(one({ share: '0', result: 0 })).toEqual(['ZERO', '0/1', true])
  })

  it('has no grade when every part has 0%', () => {
    const e = buildFact({ exams: [{ share: '0', result: ['1', '1'] }], share: '0', released: true })
    expect([subjectGrade(e).complete, isReady(e)]).toEqual([false, false])
  })

  it.each<[string, Case, boolean]>([
    ['started on the last day', { startedOn: '2026-11-10' }, true],
    ['started one day later', { startedOn: '2026-11-11' }, false],
    ['ended early on the last day', { endedOn: '2026-11-10' }, true],
    ['ended early one day before', { endedOn: '2026-11-09' }, false],
  ])('a missing submission is 0 only for a student who was there (3.2): %s', (_name, c, zero) => {
    expect(one({ result: 0 }, c)).toEqual(zero ? ['ZERO', '0/1', true] : null)
  })

  it.each<[string, ExamCase]>([
    ['not released', { result: ['12', '20'], released: false }],
    ['hidden by an own makeup exam', { result: ['12', '20'], visible: false }],
    ['nothing submitted, hidden by an own makeup exam', { result: 0, visible: false }],
    ['still running', { result: 'RUNNING' }],
    ['without points (5.1)', { result: ['0', '0'] }],
  ])('a result that is %s is not used (3.3)', (_name, x) => {
    expect(one(x)).toBeNull()
    expect(one(x, { from: old, startedOn: '2026-10-01' })).toEqual(['MOVED', '10/1', false])
  })

  it('a missing activities grade is never 0 (3.4), and an entered 0 is a grade', () => {
    expect(part(buildFact(), 'activities')).toBeNull()
    expect(part(buildFact({ activities: ['0', '20'] }), 'activities')).toEqual(['ACTIVITIES', '0/1', false])
  })

  it('an entered grade is scaled exactly to the present percentage (5.2)', () => {
    expect(part(buildFact({ activities: ['17', '20'], share: '33.33' }), 'activities')).toEqual(['ACTIVITIES', '56661/2000', false])
  })
})

describe('a moved grade (8.1 to 8.4, 8.10)', () => {
  const START = '2026-12-01'
  const old = (c: Case = {}) => buildFact({ id: 'old', endedOn: START, transferredTo: true, exams: [{ result: ['17', '20'] }], activities: ['10', '20'], ...c })
  const now = (from: EnrollmentFact, x: ExamCase = {}, c: Case = {}) => buildFact({ from, startedOn: START, exams: [{ share: '30', ...x }], share: '10', ...c })

  it('is scaled to the new percentages, for exams and activities', () => {
    expect(part(now(old()))).toEqual(['MOVED', '51/2', false])
    expect(part(now(old()), 'activities')).toEqual(['MOVED', '5/1', false])
  })

  it('also moves an admin grade, and moves again with a second transfer', () => {
    expect(part(now(old({ exams: [{ admin: ['0', '40'] }] })))).toEqual(['MOVED', '0/1', false])
    const second = buildFact({ id: 'third', from: { ...now(old()), endedOn: '2026-12-20' }, startedOn: '2026-12-20', exams: [{ share: '100' }] })
    expect(part(second)).toEqual(['MOVED', '85/1', false])
  })

  it.each<[string, string | null, boolean]>([
    ['one day before the transfer', '2026-11-30', true], ['on the day of the transfer', START, false], ['later', '2026-12-10', false], ['without a date', null, false],
  ])('a 0 for a missing submission moves only when the new exam ended before (8.2): %s', (_name, endDay, moves) => {
    expect(part(now(old({ exams: [{ result: 0 }] }), { endDay }))).toEqual(moves ? ['MOVED', '0/1', true] : null)
  })

  it('the new exam gives its own 0 when it ended later without a submission', () => {
    expect(part(now(old({ exams: [{ result: 0 }] }), { result: 0, endDay: '2026-12-10' }))).toEqual(['ZERO', '0/1', true])
  })

  it.each<[string, Case, boolean]>([
    ['submitted, and the results are not out', { exams: [{ result: ['17', '20'], released: false }] }, true],
    ['submitted, and an own makeup exam hides it', { exams: [{ result: ['17', '20'], visible: false }] }, true],
    ['still running', { exams: [{ result: 'RUNNING' }] }, true],
    ['nothing submitted, and an own makeup exam is open', { exams: [{ released: false }], openMakeups: ['MIDTERM'] }, true],
    ['nothing submitted, and the results are not out', { exams: [{ released: false }] }, false],
    ['a mistake', { exams: [{ result: ['17', '20'], released: false }], mistake: true }, false],
  ])('the new exam gives no 0 while the grade of the old class is awaited (3.3, 8.1): %s', (_name, c, waits) => {
    const zero = { result: 0, endDay: '2026-12-10' } as const
    const wanted = waits ? null : ['ZERO', '0/1', true]
    expect(part(now(old(c), zero))).toEqual(wanted)
    expect(part(now({ ...now(old(c)), endedOn: START }, zero))).toEqual(wanted) // After a second transfer
    expect(part(now(old(c), { result: ['5', '20'], endDay: '2026-12-10' }))).toEqual(['RESULT', '15/2', false]) // 8.4
  })

  it('an additional exam does not move (8.3)', () => {
    const x: ExamCase = { type: 'ADDITIONAL', result: ['5', '5'] }
    const e = now(old({ exams: [x] }), { type: 'ADDITIONAL', result: 0 })
    expect(part(e, 'ADDITIONAL')).toBeNull() // Ended before the transfer: no grade until admin gives one
  })

  it('the new result and the new activities grade win (8.4)', () => {
    const e = now(old(), { result: ['10', '20'], endDay: '2026-12-10' }, { activities: ['4', '10'] })
    expect([part(e), part(e, 'activities')]).toEqual([['RESULT', '15/1', false], ['ACTIVITIES', '4/1', false]])
  })

  it('nothing moves from a membership that was a mistake', () => {
    expect(part(now(old({ mistake: true })))).toBeNull()
  })
})

describe('a final grade', () => {
  const full: Case = { exams: [{ result: ['12', '20'], used: ['12', '20'] }, { result: 0, used: 0 }], activities: ['20', '20'], released: true }

  it('is ready first, and final after the release', () => {
    expect(isReady(buildFact({ ...full, released: false }))).toBe(true)
    const e = buildFact(full), g = subjectGrade(e)
    expect([isReady(e), g.final, g.passed, keyOf(g.value)]).toEqual([false, true, false, '44/1'])
  })

  it.each<[string, Case]>([
    ['a part has no grade', { activities: undefined }], ['the enrollment ended', { endedOn: '2026-12-01' }], ['it was a mistake', { mistake: true }],
  ])('is neither ready nor final when %s', (_name, c) => {
    expect(isReady(buildFact({ ...full, ...c, released: false }))).toBe(false)
    expect(subjectGrade(buildFact({ ...full, ...c }))).toMatchObject({ final: false, passed: null })
  })

  it('passes with exactly the pass mark, and not just below (5.4)', () => {
    const with_ = (points: string, passMark = 60) => subjectGrade(buildFact({ exams: [{ share: '100', result: [points, '100'], used: [points, '100'] }], share: '0', released: true, passMark })).passed
    expect([with_('60'), with_('59.99'), with_('59.99', 59), with_('60', 61)]).toEqual([true, false, true, false])
  })

  it('keeps the points of the release when the exam gives others later (3.7), but an admin grade wins', () => {
    const changed: ExamCase = { result: ['20', '20'], used: ['12', '20'] }
    expect(one(changed, { released: true })).toEqual(['RESULT', '24/1', false])
    expect(one(changed)).toEqual(['RESULT', '40/1', false]) // The release has ended
    expect(one({ ...changed, admin: ['1', '40'] }, { released: true })).toEqual(['ADMIN', '1/1', false])
    expect(one({ result: ['20', '20'], visible: false, used: ['12', '20'] }, { released: true })).toEqual(['RESULT', '24/1', false]) // 3.3
  })

  it('does not keep the points of a part that has 0% now, because it is no part of the grade (3.7)', () => {
    const e = buildFact({ exams: [{ share: '0', result: ['20', '20'], used: ['12', '20'] }], released: true })
    expect(gradeInUse(e, partsOf(e.offering)[0])).toMatchObject({ source: 'RESULT', points: whole(20) })
  })
})

describe('results that wait for a decision (3.7, 7.5, 7.6)', () => {
  const list = (x: ExamCase, c: Case = {}) => pendingResults(buildFact({ exams: [x], ...c })).map((p) => [p.part.key, p.inUse?.source, keyOf(p.result.points)])
  const released: Case = { released: true }

  it('has a changed result beside a final grade, once', () => {
    expect(list({ result: ['20', '20'], used: ['12', '20'] }, released)).toEqual([['MIDTERM', 'RESULT', '20/1']])
    expect(list({ result: ['12', '20'], used: ['12', '20'] }, released)).toEqual([])
    expect(list({ result: ['12', '20'], used: ['12', '20'], attemptId: 'x' }, released)).toEqual([])
    expect(list({ result: ['20', '20'], used: ['12', '20'] })).toEqual([]) // Not released: the new result is in use
    expect(list({ result: ['20', '20'], used: ['12', '20'], share: '0' }, released)).toEqual([]) // No part of the final grade
  })

  it('is another result with another attempt, another old class, or other points, and never without one', () => {
    const result = { attemptId: 'a', movedFromId: null, points: whole(10), total: whole(20) }
    expect(samePoints(result, { ...result })).toBe(true)
    for (const other of [{ attemptId: 'b' }, { movedFromId: 'old' }, { points: whole(11) }, { total: whole(21) }]) {
      expect([other, samePoints(result, { ...result, ...other })]).toEqual([other, false])
    }
    expect([samePoints(undefined, undefined), samePoints(result, undefined)]).toEqual([false, false])
  })

  it('has a result beside an admin grade, but not a missing submission', () => {
    expect(list({ admin: ['30', '40'], result: ['20', '20'] })).toEqual([['MIDTERM', 'ADMIN', '20/1']])
    expect(list({ admin: ['30', '40'], result: 0 })).toEqual([])
    expect(list({ admin: ['30', '40'], result: ['20', '20'], visible: false })).toEqual([])
    expect(list({ admin: ['30', '40'], result: ['20', '20'], share: '0' })).toHaveLength(1)
  })

  it('leaves out a result that admin kept away, until it changes again', () => {
    expect(list({ admin: ['30', '40'], result: ['20', '20'], kept: ['20', '20'] })).toEqual([])
    expect(list({ admin: ['30', '40'], result: ['19', '20'], kept: ['20', '20'] })).toHaveLength(1)
  })

  it('has nothing of an enrollment that ended or was a mistake', () => {
    const x: ExamCase = { admin: ['30', '40'], result: ['20', '20'] }
    expect([list(x, { endedOn: '2026-12-01' }), list(x, { mistake: true })]).toEqual([[], []])
  })

  it('still has a result of the old class after a transfer (8.1), but not of an additional exam (8.3)', () => {
    const moved = { endedOn: '2026-12-01', transferredTo: true }
    const x: ExamCase = { admin: ['30', '40'], result: ['20', '20'] }
    expect(list(x, moved)).toEqual([['MIDTERM', 'ADMIN', '20/1']])
    expect([list({ ...x, type: 'ADDITIONAL' }, moved), list(x, { ...moved, mistake: true })]).toEqual([[], []])
  })
})
