import { describe, expect, it } from 'vitest'
import type { Warning } from '@/lib/academics/warnings'
import { fillText, messages, warningText } from '@/lib/i18n'

describe('fillText', () => {
  it('fills in numbers and names, also more than once', () => {
    expect(fillText('{a} - {b} - {a}', { a: 0, b: 'x' })).toBe('0 - x - 0')
  })

  it('does not read a name as a pattern', () => {
    expect(fillText('({a}) ({b})', { a: '$& {b} $1', b: 'x' })).toBe('($& {b} $1) (x)')
  })

  it('leaves a name without a value, so the mistake is seen', () => {
    expect(fillText('{a}', {})).toBe('{a}')
  })
})

describe('warningText', () => {
  // One of each code, with the values that must be in the text
  const cases: { [C in Warning['code']]: [Extract<Warning, { code: C }>['params'], ...string[]] } = {
    W1: [{ count: 4, semester: 'FIRST', subjects: ['a', 'b', 'c', 'd'] }, ' 4 '],
    W2: [{ count: 5, semester: 'SECOND' }, ' 5 ', messages.academics.semester.SECOND],
    W3: [{ subject: 'فقه' }, 'فقه'],
    W4: [{ subject: 'a' }],
    W5: [{ count: 17 }, ' 17.'],
    W6: [{}],
    W7: [{ count: 120 }, ' 120.'],
    W8: [{ subject: 'a' }],
    W9: [{}],
    W10: [{ class: 'Class A' }, ': Class A.'],
    W11: [{}],
    W12: [{}],
    W13: [{}],
    W14: [{ label: 'STAYED' }, `"${messages.academics.status.STAYED}"`],
    W15: [{ studyYear: 3 }, messages.academics.studyYear[3]],
    W16: [{}],
    W17: [{ class: 'Class B' }, ': Class B.'],
    W18: [{ studyYear: 1 }, messages.academics.studyYear[1]],
    W27: [{ date: '2027-01-16' }, ': 16 كانون الثاني 2027.'],
    W28: [{}],
    W29: [{}],
    W30: [{}],
    W31: [{}],
    W32: [{ date: '2027-07-01' }, ': 1 تموز 2027.'],
    W33: [{}],
    W34: [{}],
    W35: [{}],
    W36: [{}],
  }

  it.each(Object.entries(cases))('fills in the text of %s', (code, [params, ...values]) => {
    const text = warningText({ code, params } as Warning)
    expect(text).not.toMatch(/[{}]|undefined/)
    for (const value of values) expect(text).toContain(value)
    expect(text.length).toBeGreaterThan(10)
  })
})
