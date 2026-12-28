import { describe, expect, it } from 'vitest'
import { groupWarnings, unconfirmed, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import { buildStudent } from './build-state'

const W1 = (count: number, subjects = ['a', 'b', 'c', 'd']): Warning => ({
  code: 'W1',
  params: { count, semester: 'FIRST', subjects },
})
const W10 = (name: string): Warning => ({ code: 'W10', params: { class: name } })
const W20 = (...starts: string[]): Warning => ({
  code: 'W20',
  params: { slots: starts.map((start) => ({ day: '2030-10-05', start, end: '13:00' })) },
})
const W9: Warning = { code: 'W9', params: {} }
const W13: Warning = { code: 'W13', params: {} }

const ali = { id: 'student-1', name: 'Ali' }
const omar = { id: 'student-2', name: 'Omar' }
const seen = (groups: WarningGroup[]) => groups.map((group) => group.fingerprint)

describe('groupWarnings', () => {
  it('makes one group for one student, and none without a warning', () => {
    const warnings = [W1(4), W9]
    expect(groupWarnings(ali, warnings)).toEqual([
      { student: ali, warnings, fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) },
    ])
    expect(groupWarnings(ali, [])).toEqual([])
  })

  it('never carries more about the student than the ID and the name, because the browser gets it', () => {
    const [{ student }] = groupWarnings(buildStudent([], [], ali), [W9])
    expect(student).toEqual(ali)
  })
})

describe('a confirmation by admin', () => {
  const groups = [...groupWarnings(null, [W13]), ...groupWarnings(ali, [W1(4), W9]), ...groupWarnings(omar, [W9])]

  it('is needed when there is a warning', () => {
    expect(unconfirmed(groups, [], false)).toBe(groups)
    expect(unconfirmed([], [], false)).toBeNull()
  })

  it('is accepted for the same warnings, in any order', () => {
    const again = [...groupWarnings(omar, [W9]), ...groupWarnings(ali, [W9, W1(4)]), ...groupWarnings(null, [W13])]
    expect(unconfirmed(again, seen(groups), false)).toBeNull()
  })

  it.each<[string, Warning[], Warning[]]>([
    ['another number', [W1(4)], [W1(5)]],
    ['another subject', [W1(4)], [W1(4, ['a', 'b', 'c', 'x'])]],
    ['another class name', [W10('A')], [W10('B')]],
    ['another date', [W20('10:00')], [W20('10:30')]],
    ['one more date', [W20('10:00')], [W20('10:00', '12:00')]],
    ['another warning', [W9], [W13]],
    ['one more warning', [W9], [W9, W13]],
    ['one warning less', [W9, W13], [W9]],
  ])('is not accepted for %s', (_case, before, after) => {
    const now = groupWarnings(ali, after)
    expect(unconfirmed(now, seen(groupWarnings(ali, before)), false)).toBe(now)
  })

  it('is not accepted for the same warning of another student, or of the whole action', () => {
    for (const other of [omar, null]) {
      const now = groupWarnings(ali, [W9])
      expect(unconfirmed(now, seen(groupWarnings(other, [W9])), false)).toBe(now)
    }
  })

  it('stays valid for the others when admin takes a student out', () => {
    const left = groups.filter((group) => group.student?.id !== omar.id)
    expect(unconfirmed(left, seen(left), false)).toBeNull()
    // The client must take out the warnings of this student too
    expect(unconfirmed(left, seen(groups), false)).toBe(left)
  })

  it('is not needed any more when all warnings are gone', () => {
    expect(unconfirmed([], seen(groups), false)).toBeNull()
  })

  it('does not count something else than a fingerprint', () => {
    expect(unconfirmed(groups, ['', 'W13', 'x'.repeat(64)], false)).toBe(groups)
    const one = groupWarnings(ali, [W9])
    expect(unconfirmed(one, [...seen(one), ...seen(one)], false)).toBeNull()
    expect(unconfirmed(one, [...seen(one), 'x'], false)).toBe(one)
  })
})

describe('an automatic change', () => {
  const slot = { day: '2030-10-05', start: '10:00', end: '11:00' }
  // One of each code, so a new code must be decided here
  const all: { [C in Warning['code']]: Extract<Warning, { code: C }>['params'] } = {
    W1: { count: 4, semester: 'FIRST', subjects: [] }, W2: { count: 4, semester: 'FIRST' }, W3: { subject: 'a' }, W4: { subject: 'a' }, W5: { count: 1 },
    W6: {}, W7: { count: 1 }, W8: { subject: 'a' }, W9: {}, W10: { class: 'A' }, W11: {}, W12: {}, W13: {},
    W14: { label: 'PASSED' }, W15: { studyYear: 1 }, W16: {}, W17: { class: 'A' }, W18: { studyYear: 1 },
    W19: { days: [slot.day] }, W20: { slots: [slot] }, W21: { slots: [slot] },
    W22: { teacher: 'T', subject: 'a', slots: [slot] }, W23: { subject: 'a', count: 1, slots: [slot] },
    W24: { subject: 'a', other: 'b', count: 1 }, W25: { subject: 'a', count: 1, slots: [slot] }, W26: {},
    W27: { date: slot.day }, W28: {}, W29: {}, W30: {}, W31: {}, W32: { date: slot.day }, W33: {}, W34: {}, W35: {}, W36: {},
    W46: { total: '90' }, W47: { count: 1 }, W48: { exam: 'E', subject: 'a' }, W49: { count: 1, students: [] }, W50: { count: 1 }, W51: { count: 1 },
    W52: { label: 'PASSED' }, W53: { subjects: ['a'] }, W54: {},
    W55: { class: 'A', from: slot.day, to: slot.day }, W56: { exam: 'E', subject: 'a' },
    W57: {}, W58: {}, W59: { name: 'A' },
  }

  it('goes on with W13 and W24 only', () => {
    const goesOn = Object.entries(all)
      .filter(([code, params]) => unconfirmed(groupWarnings(ali, [{ code, params } as Warning]), [], true) === null)
    expect(goesOn.map(([code]) => code)).toEqual(['W13', 'W24'])
    expect(unconfirmed(groupWarnings(ali, [W13, { code: 'W24', params: all.W24 }]), [], true)).toBeNull()
  })

  it('stops for every other warning, and returns only the reasons', () => {
    const late = groupWarnings(ali, [W13])
    const inactive = groupWarnings(omar, [W13, W9])
    expect(unconfirmed([...late, ...inactive], [], true)).toEqual(inactive)
  })

  it('does not read a confirmation', () => {
    const groups = groupWarnings(ali, [W9])
    expect(unconfirmed(groups, seen(groups), true)).toEqual(groups)
  })
})
