import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeIdNumberHmac, extractLast4Digits } from '@/lib/security'

const SECRET = 'known-value-key-0123456789-abcdefghij'

beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/alakademia_test')
  vi.stubEnv('HMAC_SECRET', SECRET)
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

describe('extractLast4Digits', () => {
  it.each([
    ['123456789', '6789'],
    ['123450000', '0000'],
    ['123450012', '0012'],
  ])('takes %s to %s', (idNumber, expected) => {
    expect(extractLast4Digits(idNumber)).toBe(expected)
  })
})
