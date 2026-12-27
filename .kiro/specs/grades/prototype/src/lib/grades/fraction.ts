/** An exact number: n ÷ d, reduced, d above 0. Every grade is one, and only display.ts rounds (5.3) */
export type Fraction = { readonly n: bigint; readonly d: bigint }

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b))
function make(n: bigint, d: bigint): Fraction {
  if (d === 0n) throw new RangeError('Division by zero')
  const g = gcd(n, d) || 1n, sign = d < 0n ? -1n : 1n
  return { n: (sign * n) / g, d: (sign * d) / g }
}
export const ZERO: Fraction = { n: 0n, d: 1n }
export const whole = (n: number): Fraction => ({ n: BigInt(n), d: 1n })

/** From the text of a decimal, as PostgreSQL and Prisma give it. Never from a JavaScript number with decimals */
export function decimal(text: string): Fraction {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!m) throw new TypeError('Not a decimal')
  const digits = m[3] ?? ''
  return make(BigInt(`${m[1]}${m[2]}${digits}`), 10n ** BigInt(digits.length))
}
export const add = (a: Fraction, b: Fraction) => make(a.n * b.d + b.n * a.d, a.d * b.d)
export const times = (a: Fraction, b: Fraction) => make(a.n * b.n, a.d * b.d)
export const over = (a: Fraction, b: Fraction) => make(a.n * b.d, a.d * b.n)
export const compare = (a: Fraction, b: Fraction) => { const x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0 }
export const equal = (a: Fraction, b: Fraction) => a.n === b.n && a.d === b.d
export const sum = (all: Fraction[]) => all.reduce(add, ZERO)
/** Null for an empty list: there is no average, and never a 0 */
export const average = (all: Fraction[]) => (all.length === 0 ? null : over(sum(all), whole(all.length)))
/** The same number always gives the same text, for example '51/2'. To compare what a page showed */
export const keyOf = (a: Fraction) => `${a.n}/${a.d}`
