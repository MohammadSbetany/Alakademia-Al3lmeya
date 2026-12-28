import { describe, expect, it } from 'vitest'
import type { Warning } from '@/lib/academics/warnings'
import { fillText, messages, warningDates, warningText } from '@/lib/i18n'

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

const first = { day: '2030-10-05', start: '10:00', end: '11:30' }
const second = { day: '2030-10-12', start: '12:00', end: '13:00' }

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
    W19: [{ days: ['2030-10-05'] }, ': 5\u00A0تشرين الأول 2030.'],
    W20: [{ slots: [first] }, ': 5\u00A0تشرين الأول 2030، 10:00\u00A0ص – 11:30\u00A0ص.'],
    W21: [{ slots: [first] }, ': 5\u00A0تشرين الأول 2030، 10:00\u00A0ص – 11:30\u00A0ص.'],
    W22: [{ teacher: 'T', subject: 'a', slots: [first] }, ' T ', ': a، 5\u00A0تشرين الأول 2030، 10:00\u00A0ص – 11:30\u00A0ص.'],
    W23: [{ subject: 'a', count: 31, slots: [first] }, ': a، 5\u00A0تشرين الأول 2030، 10:00\u00A0ص – 11:30\u00A0ص.', ' 31.'],
    W24: [{ subject: 'a', other: 'b', count: 9 }, ' a ', ' b.', ' 9.'],
    W25: [{ subject: 'a', count: 31, slots: [first] }, ' 31.'],
    W26: [{}],
    W27: [{ date: '2027-01-16' }, ': 16\u00A0كانون الثاني 2027.'],
    W28: [{}],
    W29: [{}],
    W30: [{}],
    W31: [{}],
    W32: [{ date: '2027-07-01' }, ': 1\u00A0تموز 2027.'],
    W33: [{}],
    W34: [{}],
    W35: [{}],
    W36: [{}],
    W46: [{ total: '90' }, ' 90% ', ' 90.'],
    W47: [{ count: 4 }, ' 4.'],
    W48: [{ exam: 'E', subject: 'a' }, ': E.'],
    W49: [{ count: 7, students: [{ name: 'S', old: '80', new: '81' }] }, ' 7.'],
    W50: [{ count: 5 }, ' 5.'],
    W51: [{ count: 6 }, ' 6.'],
    W52: [{ label: 'PASSED' }, `: ${messages.academics.status.PASSED}.`],
    W53: [{ subjects: ['a', 'b'] }, ': a، b.'],
    W54: [{}],
    W55: [
      { class: 'Class A', from: '2030-10-01', to: '2030-10-10' }, '«Class A»', '1\u00A0تشرين الأول 2030', '10\u00A0تشرين الأول 2030',
    ],
    W56: [{ exam: 'E', subject: 'a' }, ': E.'],
    W57: [{}],
    W58: [{}],
    W59: [{ name: 'مريم أحمد' }, 'حساب «مريم أحمد» حساب مدير'],
  }

  it.each(Object.entries(cases))('fills in the text of %s', (code, [params, ...values]) => {
    const text = warningText({ code, params } as Warning)
    expect(text).not.toMatch(/[{}]|undefined/)
    for (const value of values) expect(text).toContain(value)
    expect(text.length).toBeGreaterThan(10)
  })
})

describe('a warning about several lectures', () => {
  const slots = [first, second]
  const lines = ['5\u00A0تشرين الأول 2030، 10:00\u00A0ص – 11:30\u00A0ص', '12\u00A0تشرين الأول 2030، 12:00\u00A0م – 1:00\u00A0م']
  const text = messages.warning

  it.each<[Warning, string, string[]]>([
    [{ code: 'W19', params: { days: [first.day, second.day] } }, text.W19.replace(': {date}', ''), ['5\u00A0تشرين الأول 2030', '12\u00A0تشرين الأول 2030']],
    [{ code: 'W20', params: { slots } }, text.W20.replace(': {date}، {time}', ''), lines],
    [{ code: 'W21', params: { slots } }, text.W21.replace(': {date}، {time}', ''), lines],
    [
      { code: 'W22', params: { teacher: 'T', subject: 'a', slots } },
      text.W22.replace('{teacher}', 'T').replace('{subject}، {date}، {time}', 'a'), lines,
    ],
    [
      { code: 'W23', params: { subject: 'a', count: 31, slots } },
      text.W23.replace('{subject}، {date}، {time}', 'a').replace('{count}', '31'), lines,
    ],
    [
      { code: 'W25', params: { subject: 'a', count: 31, slots } },
      text.W25.replace('{count}', '31'), lines.map((line) => `a: ${line}`),
    ],
  ])('$code ends its text before the dates, and lists them', (warning, expected, dates) => {
    expect(warningText(warning)).toBe(expected)
    expect(expected).not.toMatch(/[{}]/)
    expect(warningDates(warning)).toEqual(dates)
  })

  it('has no list when the text has the only date, except for W25', () => {
    expect(warningDates({ code: 'W19', params: { days: [first.day] } })).toEqual([])
    expect(warningDates({ code: 'W22', params: { teacher: 'T', subject: 'a', slots: [first] } })).toEqual([])
    expect(warningDates({ code: 'W25', params: { subject: 'a', count: 1, slots: [first] } })).toEqual([`a: ${lines[0]}`])
    expect(warningDates({ code: 'W24', params: { subject: 'a', other: 'b', count: 9 } })).toEqual([])
    expect(warningDates({ code: 'W9', params: {} })).toEqual([])
  })
})
