import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computeIdNumberHmac, isOwnToken, newToken, tokenKey } from '@/lib/security'

const useSecret = (secret: string) => vi.stubEnv('HMAC_SECRET', secret)

beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/alakademia_test')
  useSecret('x'.repeat(32))
  vi.stubEnv('HMAC_SECRET_EXTRA', undefined)
})
afterEach(() => vi.unstubAllEnvs())

it('knows its own tokens: 64 hex characters, each one different', () => {
  const tokens = Array.from({ length: 200 }, newToken)
  for (const token of tokens) {
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(isOwnToken(token)).toBe(true)
  }
  expect(new Set(tokens.map((token) => token.slice(0, 32))).size).toBe(200)
})

it('refuses a token with one other character, at every place', () => {
  const token = newToken()
  for (let i = 0; i < 64; i++) {
    const other = token[i] === '0' ? '1' : '0'
    expect(isOwnToken(token.slice(0, i) + other + token.slice(i + 1))).toBe(false)
  }
})

it.each([
  ['nothing', () => undefined],
  ['an empty text', () => ''],
  ['one character less', () => newToken().slice(1)],
  ['one character more', () => `${newToken()}0`],
  ['a line end', () => `${newToken()}\n`],
  ['capital letters', () => `${'A'.repeat(32)}${newToken().slice(32)}`],
  ['its own token in capital letters', () => newToken().replace(/^./, 'a').toUpperCase()],
  ['letters of more than one byte', () => 'ع'.repeat(64)],
  ['random characters, as before this change', () => 'ab12'.repeat(16)],
])('refuses %s', (_case, make) => {
  expect(isOwnToken(make())).toBe(false)
})

it('refuses a token that was made with another secret', () => {
  const token = newToken()
  useSecret('y'.repeat(32))
  expect(isOwnToken(token)).toBe(false)
})

it('still knows the tokens from before the extra secrets', () => {
  useSecret('known-value-key-0123456789-abcdefghij')
  // Made by newToken() of the version without HMAC_SECRET_EXTRA
  for (const token of [
    '8c8bcd301371d5be44b71bfade0883f2c6e78807e111a0f3462800cc153038ec',
    'ac87ca9032a94564c54f77a32de52b63d5d7cda1ea3542cea7ea413cc1632291',
  ]) expect(isOwnToken(token)).toBe(true)
})

it('uses the newest secret, so who saw only the older ones cannot make a token', () => {
  const [first, second] = ['a'.repeat(32), 'b'.repeat(32)]
  const old = newToken()
  vi.stubEnv('HMAC_SECRET_EXTRA', first)
  const newer = newToken()
  expect([old, newer].map(isOwnToken)).toEqual([false, true])
  vi.stubEnv('HMAC_SECRET_EXTRA', `${first},${second}`)
  expect([old, newer, newToken()].map(isOwnToken)).toEqual([false, false, true])
})

it('has another key than the ID numbers, so no token tells the HMAC of a person', () => {
  const token = newToken()
  const [random, mark] = [token.slice(0, 32), token.slice(32)]
  expect(computeIdNumberHmac(random)).not.toContain(mark)
  // Also not the plain secret over the name of the key
  expect(createHmac('sha256', 'x'.repeat(32)).update('session token').digest('hex')).not.toContain(mark)
})

it('is counted by a hash that does not contain it', () => {
  const token = newToken()
  expect(tokenKey(token)).toMatch(/^session:[\w+/]{43}=$/)
  expect(tokenKey(token)).not.toContain(token.slice(0, 32))
  expect(tokenKey(newToken())).not.toBe(tokenKey(token))
})
