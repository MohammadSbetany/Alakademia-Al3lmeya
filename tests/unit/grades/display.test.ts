import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { gradeText, hundredths, readNumber } from '@/lib/grades/display'
import { decimal, keyOf, over, whole } from '@/lib/grades/fraction'
import { readSource, sourceFiles } from '../source-files'

const f = decimal
const text = (grade: string, max = '100', pass: number | null = null) => gradeText(f(grade), f(max), pass)

describe('a decimal of the database', () => {
  it('is read exactly', () => {
    expect(['17.50', '0.00', '33.33', '-1.5', '100'].map((x) => keyOf(f(x)))).toEqual(['35/2', '0/1', '3333/100', '-3/2', '100/1'])
    for (const wrong of ['', '1e3', '.5', '1.', 'NaN', '1,5']) expect(() => f(wrong)).toThrow(TypeError)
    expect(() => over(f('1'), f('0'))).toThrow(RangeError)
  })
})

describe('the shown grade (5.5, 5.6)', () => {
  it.each([
    ['83.94', '83.9'], ['83.95', '84'], ['83.949999', '83.9'], ['85', '85'], ['85.04', '85'], ['85.05', '85.1'], ['0', '0'], ['0.04', '0'], ['0.05', '0.1'],
    ['99.94', '99.9'], ['99.95', '99.9'], ['99.9999', '99.9'], ['100', '100'], ['100.05', '100.1'],
  ])('%s is shown as %s', (grade, shown) => expect(text(grade)).toBe(shown))

  it('never reaches the pass mark by rounding, and is not changed at or above it', () => {
    expect(['59.94', '59.95', '59.96', '59.9999', '60', '60.04', '60.05'].map((x) => text(x, '100', 60)))
      .toEqual(['59.9', '59.9', '59.9', '59.9', '60', '60', '60.1'])
    expect(text('59.95')).toBe('60') // An average has no pass mark (9.12)
  })

  it('never reaches the maximum by rounding. A full grade looks like the maximum', () => {
    expect([text('39.94', '40'), text('39.95', '40'), text('40', '40')]).toEqual(['39.9', '39.9', '40'])
    expect([text('12.25', '12.25'), text('12.24', '12.25'), text('12.29', '12.3'), text('33.32', '33.33')]).toEqual(['12.25', '12.2', '12.2', '33.3'])
  })

  it('works with a fraction that has no end', () => {
    expect(gradeText(over(whole(250), whole(3)), whole(100))).toBe('83.3')
    expect(gradeText(over(whole(200), whole(3)), whole(100))).toBe('66.7')
  })

  it('shows a percentage without zeros at the end', () => {
    expect(['40.00', '33.33', '12.50', '0.00', '100.00', '0.05'].map((x) => hundredths(f(x)))).toEqual(['40', '33.33', '12.5', '0', '100', '0.05'])
  })
})

describe('a typed number (4.3, 4.4)', () => {
  it.each([
    ['17.5', '17.5'], ['17,5', '17.5'], ['17\u066B5', '17.5'], ['\u0661\u0667\u066B\u0665', '17.5'], [' 017.50 ', '17.5'], ['20', '20'], ['20.00', '20'],
    ['0', '0'], ['00', '0'], ['0.01', '0.01'], ['19.99', '19.99'],
  ])('%s is %s', (raw, value) => expect(readNumber(raw, '20')).toBe(value))

  it.each(['20.01', '21', '-1', '-0', '1e1', '17.555', '.5', '5.', '1.2.3', '1,2,3', '1 7', 'x', '\u221E', '0x1', '1000'])(
    'refuses %s', (raw) => expect(readNumber(raw, '20')).toBeUndefined()
  )

  it('knows an empty field, which is no 0 (4.5)', () => {
    expect([readNumber('', '20'), readNumber('  ', '20')]).toEqual([null, null])
  })

  it('compares with a maximum that has decimals', () => {
    expect([readNumber('33.33', '33.33'), readNumber('33.34', '33.33')]).toEqual(['33.33', undefined])
  })
})

describe('rounding', () => {
  const ROUNDS = /Math\.(?:round|floor|ceil|trunc)|\.to(?:Fixed|Precision|Number|DecimalPlaces)\(|parseFloat|\bNumber\(|\bround\(/
  const folders = ['lib/grades', 'components/grades', 'app/student/grades']
  const files = sourceFiles.filter((file) => folders.some((folder) => file.startsWith(`${folder}/`)) || /^lib\/db\/queries\/(?:.*-)?grades?(?:-.*)?\.ts$/.test(file))

  it('is only in display.ts (5.3)', () => {
    expect(readdirSync(join(import.meta.dirname, '../../../src/lib/grades')).length).toBeGreaterThan(3)
    expect(files).toContain('lib/grades/subject.ts')
    expect(files.filter((file) => file !== 'lib/grades/display.ts' && ROUNDS.test(readSource(file)))).toEqual([])
  })
})
