import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { logUnexpectedError } from '@/lib/security'

const SECRET = 'where: { idNumberHmac: "e46e1d77" }'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

const logged = () => vi.mocked(console.error).mock.calls.flat().join('\n')

it('logs the name, the code and the place of an error, but not its message', () => {
  const error = Object.assign(new TypeError(`\nInvalid query\n  12 ${SECRET}`), { code: 'P2025' })
  logUnexpectedError('Login failed:', error)
  expect(logged()).toMatch(/^Login failed: TypeError P2025\n\s+at .*log-error\.test\.ts/)
  expect(logged()).not.toContain('Invalid query')
  expect(logged()).not.toContain('e46e1d77')
})

it.each([SECRET, null, undefined, { message: SECRET }, { code: { value: SECRET } }])(
  'accepts anything that was thrown (%#)',
  (thrown) => {
    logUnexpectedError('Login failed:', thrown)
    expect(logged()).toMatch(/^Login failed:/)
    expect(logged()).not.toContain('e46e1d77')
  }
)
