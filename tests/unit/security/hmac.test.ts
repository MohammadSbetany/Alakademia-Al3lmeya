import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeIdNumberHmac, extractLast4Digits, hmacWithSecrets, wrapHmac } from '@/lib/security'

const SECRET = 'known-value-key-0123456789-abcdefghij'

beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/alakademia_test')
  vi.stubEnv('HMAC_SECRET', SECRET)
  vi.stubEnv('HMAC_SECRET_EXTRA', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('computeIdNumberHmac', () => {
  // Made with OpenSSL, not with this code:
  // printf %s 123456789 | openssl dgst -sha256 -hmac 'known-value-key-0123456789-abcdefghij'
  it.each([
    ['123456789', '8c46a9cad8c5e5c37a9a9228b83b584200c14d5e1db56281f1f7ca6e396f3b9d'],
    ['012345678', 'cd4a04a245bb5b32495f90dfef3c5efaaaaf0a64ffb5b70d98445e0718d89110'],
  ])('matches the value of OpenSSL for %s', (idNumber, expected) => {
    expect(computeIdNumberHmac(idNumber)).toBe(expected)
  })

  it('gives the same result every time', () => {
    expect(computeIdNumberHmac('123456789')).toBe(computeIdNumberHmac('123456789'))
  })

  it('gives a different result with a different secret', () => {
    vi.stubEnv('HMAC_SECRET', 'another-value-key-0123456789-abcdefghij')
    expect(computeIdNumberHmac('123456789')).toBe(
      '7c6666ba683a32095b63704fd982c890adcebe47ee42a01b853bf4cf9596ee75'
    )
  })

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['too short', 'x'.repeat(31)],
  ])('refuses to run when the secret is %s', (_case, secret) => {
    vi.stubEnv('HMAC_SECRET', secret)
    expect(() => computeIdNumberHmac('123456789')).toThrow('HMAC_SECRET')
    expect(() => computeIdNumberHmac('123456789')).toThrow(expect.not.stringContaining('123456789'))
  })
})

describe('HMAC_SECRET_EXTRA', () => {
  const [FIRST, SECOND] = ['first-extra-key-0123456789-abcdefghij', 'second-extra-key-0123456789-abcdefghi']
  // Made with OpenSSL: the value above again with the first extra secret, and this one with the second
  const PLAIN = '8c46a9cad8c5e5c37a9a9228b83b584200c14d5e1db56281f1f7ca6e396f3b9d'
  const ONE = 'f3d943f225f67e8c8c3f77d4e1d0dc11c935e773287faffdf133676b89445bb2'
  const TWO = '2004cbfb5832ad63c59154d3f83fb1e853f6028f569e3ebf0893f86ef43134c3'

  it.each([
    ['missing', undefined, PLAIN],
    ['empty', '', PLAIN],
    ['one secret', FIRST, ONE],
    ['two secrets', `${FIRST},${SECOND}`, TWO],
  ])('%s', (_case, extra, expected) => {
    vi.stubEnv('HMAC_SECRET_EXTRA', extra)
    expect(computeIdNumberHmac('123456789')).toBe(expected)
  })

  it('needs every secret, in the right order', () => {
    const values = [[SECRET], [SECRET, FIRST], [SECRET, SECOND], [FIRST], [SECRET, FIRST, SECOND], [SECRET, SECOND, FIRST]]
      .map((secrets) => hmacWithSecrets('123456789', secrets))
    expect(new Set(values).size).toBe(values.length)
  })

  it('can be put around a saved value without the ID number', () => {
    expect(wrapHmac(PLAIN, FIRST)).toBe(ONE)
    expect(wrapHmac(ONE, SECOND)).toBe(TWO)
  })

  it('stops everything when the list is wrong, instead of using a part of it', () => {
    vi.stubEnv('HMAC_SECRET_EXTRA', `${FIRST},`)
    expect(() => computeIdNumberHmac('123456789')).toThrow('HMAC_SECRET_EXTRA')
    expect(() => computeIdNumberHmac('123456789')).toThrow(expect.not.stringContaining(FIRST))
  })
})

describe('extractLast4Digits', () => {
  it.each([
    ['123456789', '6789'],
    ['123450000', '0000'],
    ['123450012', '0012'],
    ['123456', '456'],
    ['A123456', '456'],
    ['A1234567', '4567'],
    ['AB1234567890', '7890'],
  ])('takes %s to %s, never more than it hides', (idNumber, expected) => {
    expect(extractLast4Digits(idNumber)).toBe(expected)
    expect(expected.length * 2).toBeLessThanOrEqual(idNumber.length)
  })
})
