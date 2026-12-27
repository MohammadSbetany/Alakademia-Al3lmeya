import { describe, expect, it } from 'vitest'
import { groupWarnings, unconfirmed, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import { buildStudent } from './build-state'

const W1 = (count: number, subjects = ['a', 'b', 'c', 'd']): Warning => ({
  code: 'W1',
  params: { count, semester: 'FIRST', subjects },
})
const W10 = (name: string): Warning => ({ code: 'W10', params: { class: name } })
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
  it('goes on with W13 only', () => {
    expect(unconfirmed(groupWarnings(ali, [W13]), [], true)).toBeNull()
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
