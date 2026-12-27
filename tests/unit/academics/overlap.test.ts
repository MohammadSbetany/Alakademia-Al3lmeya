import { describe, expect, it } from 'vitest'
import { overlapWarnings } from '@/lib/academics/rules'
import type { MembershipState } from '@/lib/academics/state'
import { buildClass, buildMembership, buildYear } from './build-state'

const [year1, year2] = [buildYear(2030), buildYear(2031)]
const [a, b] = [buildClass(1, year1), buildClass(1, year1)]
const inA = (data: Partial<MembershipState>) => buildMembership(a, data)
const left = (endedOn: string) => inA({ endedOn, endKind: 'LEFT' })
const inB = (startedOn: string, data: Partial<MembershipState> = {}) => buildMembership(b, { startedOn, ...data })
/** The days in both classes, for example '2030-10-01 2030-10-10' */
const days = (m: MembershipState, ...others: MembershipState[]) =>
  overlapWarnings(m, others).map(({ params }) => ('from' in params ? `${params.from} ${params.to}` : ''))

describe('overlapWarnings (W55)', () => {
  it('names the other class and the days', () => {
    const params = { class: a.name, from: '2030-10-01', to: '2030-10-10' }
    expect(overlapWarnings(inB('2030-10-01'), [left('2030-10-10')])).toEqual([{ code: 'W55', params }])
  })

  it.each([
    ['the day before the end', '2030-10-09', ['2030-10-09 2030-10-10']],
    ['on the day of leaving', '2030-10-10', []],
    ['later', '2030-10-11', []],
  ])('joining %s', (_name, startedOn, expected) => {
    expect(days(inB(startedOn), left('2030-10-10'))).toEqual(expected)
  })

  it('a transfer date belongs only to the new class', () => {
    const transferred = inA({ endedOn: '2030-10-10', endKind: 'TRANSFERRED' })
    expect(days(inB('2030-10-08'), transferred)).toEqual(['2030-10-08 2030-10-09'])
    expect(days(inB('2030-10-09'), transferred)).toEqual(['2030-10-09 2030-10-09'])
    expect(days(inB('2030-10-10'), transferred)).toEqual([])
  })

  it('also with a class that began and ended later, and with several', () => {
    const short = inA({ startedOn: '2030-11-01', endedOn: '2030-12-01', endKind: 'REMOVED' })
    expect(days(inB('2030-10-01'), short, left('2030-10-05'))).toEqual(['2030-11-01 2030-12-01', '2030-10-01 2030-10-05'])
    // An ended membership that comes back after a mistake
    expect(days(inB('2030-09-01', { endedOn: '2030-11-01', endKind: 'LEFT' }), short)).toEqual([])
  })

  it('a year result does not end the lectures, but the academic year does', () => {
    const passed = inA({ result: 'PASSED', resultAt: new Date('2031-02-10T09:00:00Z') })
    expect(days(inB('2031-03-01'), passed)).toEqual(['2031-03-01 2031-06-30'])
    // The class of the next year, chosen before this year has ended
    expect(days(buildMembership(buildClass(2, year2), { startedOn: '2031-06-10' }), passed)).toEqual([])
    // The leaving was recorded after the year
    expect(days(buildMembership(buildClass(2, year2), { startedOn: '2031-09-01' }), left('2031-09-20'))).toEqual([])
  })

  it('not with a mistake, single subjects, or an earlier time in the same class', () => {
    expect(days(inB('2030-10-01'), inA({ mistakeActionId: 'x' }), inA({ kind: 'SUBJECT_ONLY' }))).toEqual([])
    expect(days(inB('2030-10-01'), inB('2030-09-01', { endedOn: '2030-10-10', endKind: 'LEFT' }))).toEqual([])
  })
})
