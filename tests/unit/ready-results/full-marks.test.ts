import { describe, expect, it } from 'vitest'
import { countedGrade, hasFullMarks } from '@/lib/ready-results/full-marks'
import { buildFact, type Case, type ExamCase } from '../grades/build-facts'

const full = (exam: ExamCase, rest: Case = {}) => hasFullMarks(buildFact({ exams: [exam], ...rest }), 'MIDTERM')
const source = (exam: ExamCase, rest: Case = {}) => countedGrade(buildFact({ exams: [exam], ...rest }), 'MIDTERM')?.source ?? null

describe('full marks (2.2)', () => {
  it.each<[boolean, [string, string]]>([
    [true, ['5.5', '5.5']], [true, ['20.00', '20']], [true, ['0.1', '0.1']],
    [false, ['99.99', '100']], [false, ['999.99', '1000']], [false, ['19', '20']], [false, ['0', '20']],
  ])('%s for %j', (expected, result) => {
    expect(full({ result })).toBe(expected)
  })

  it('needs an exam with points, also for an admin grade', () => {
    expect(full({ result: ['0', '0'] })).toBe(false)
    expect(full({ result: ['0', '0'], admin: ['40', '40'] })).toBe(false)
  })

  it('needs a submission, or a grade of admin', () => {
    expect(source({ result: 0 })).toBeNull()
    expect(source({ result: 0, used: 0 }, { released: true })).toBeNull()
    expect(full({ result: 0, admin: ['40', '40'] })).toBe(true)
  })

  it('knows only the exams of the offering', () => {
    expect(hasFullMarks(buildFact({ exams: [{ result: ['20', '20'] }] }), 'another')).toBe(false)
  })
})

describe('the grade in use (2.3)', () => {
  it('is the one of admin, in both directions', () => {
    expect(full({ result: ['10', '20'], admin: ['40', '40'] })).toBe(true)
    expect(full({ result: ['20', '20'], admin: ['39.99', '40'] })).toBe(false)
    expect(full({ result: ['20', '20'], admin: 'removed' })).toBe(true)
    // Entered when the exam had another percentage
    expect(full({ result: ['10', '20'], admin: ['30', '30'], share: '40' })).toBe(true)
  })

  it('keeps the points of a final grade, until admin accepted another result', () => {
    expect(full({ result: ['20', '20'], used: ['10', '20'] }, { released: true })).toBe(false)
    expect(full({ result: ['10', '20'], used: ['20', '20'] }, { released: true })).toBe(true)
    // Not final any more: the result of now
    expect(full({ result: ['20', '20'], used: ['10', '20'] })).toBe(true)
  })

  it('has the same order with 0% (2.4)', () => {
    expect(full({ result: ['20', '20'], share: '0' })).toBe(true)
    expect(full({ result: ['20', '20'], share: '0', admin: ['1', '40'] })).toBe(false)
    expect(full({ result: ['10', '20'], share: '0', admin: ['40', '40'] })).toBe(true)
  })

  it('is the moved one after a transfer (2.5)', () => {
    const from = buildFact({ exams: [{ id: 'old', type: 'MIDTERM', result: ['30', '30'] }], endedOn: '2026-12-01', transferredTo: true })
    const rest = { from, startedOn: '2026-12-01' }
    expect(source({ result: 0 }, rest)).toBe('MOVED')
    expect(full({ result: 0 }, rest)).toBe(true)
    expect(full({ result: 0, admin: ['39', '40'] }, rest)).toBe(false)
  })
})

describe('an own makeup exam that is open (2.8)', () => {
  it.each<[string, ExamCase, Case?]>([
    ['the old attempt', { result: ['20', '20'], visible: false }],
    ['a final grade', { result: ['20', '20'], used: ['20', '20'], visible: false }, { released: true }],
    ['a running attempt', { result: 'RUNNING', released: true, visible: false }],
  ])('leaves out %s', (_, exam, rest) => {
    expect(source(exam, rest)).toBeNull()
  })

  it('does not change a grade of admin', () => {
    expect(full({ result: ['10', '20'], visible: false, admin: ['40', '40'] })).toBe(true)
  })
})
