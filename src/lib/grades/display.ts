import { convertArabicDigits } from '@/lib/security/normalize'
import { compare, decimal, whole, type Fraction } from './fraction'

// The only place that rounds (5.5, 5.6). Its result is a text, so nobody can calculate with it

/** An exact decimal without zeros at the end: a percentage, an entered grade, points */
export function exactText(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value
}
/** A value with at most 2 decimals, such as a percentage */
export function hundredths(value: Fraction): string {
  const h = (value.n * 100n) / value.d, rest = String(h % 100n).padStart(2, '0')
  return exactText(`${h / 100n}.${rest}`)
}

/**
 * One decimal, halves up. Down instead, when the exact grade is below its maximum or the pass mark
 * and the rounded one would not be. A full grade looks exactly like its maximum
 */
export function gradeText(grade: Fraction, max: Fraction, passMark: number | null = null): string {
  if (compare(grade, max) === 0) return hundredths(max)
  const down = (grade.n * 10n) / grade.d
  let tenths = (grade.n * 20n + grade.d) / (grade.d * 2n)
  for (const limit of [max, ...(passMark === null ? [] : [whole(passMark)])]) {
    if (compare(grade, limit) < 0 && compare({ n: tenths, d: 10n }, limit) >= 0) tenths = down
  }
  return exactText(`${tenths / 10n}.${tenths % 10n}`)
}

/** What a person typed, with a decimal point, comma or Arabic decimal sign (4.3, 4.4), also for percentages (2.3). Undefined: not valid. Null: empty */
export function readNumber(raw: string, max: string): string | null | undefined {
  const text = convertArabicDigits(raw.trim()).replace(/[,\u066b]/, '.')
  if (text === '') return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text) || compare(decimal(text), decimal(max)) > 0) return undefined
  return exactText(text).replace(/^0+(?=\d)/, '')
}
