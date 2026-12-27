import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hideErrorDetails, logUnexpectedError } from '@/lib/security'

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

it('is not fooled by a value that looks like a place', () => {
  logUnexpectedError('Login failed:', new Error('Invalid value: "x\n    at e46e1d77"'))
  expect(logged()).toMatch(/^Login failed: Error \n\s+at .*log-error\.test\.ts/)
  expect(logged()).not.toContain('e46e1d77')

  // The stack still has the first message
  const changed = Object.assign(new Error('x\n    at e46e1d77'), { message: 'other' })
  logUnexpectedError('Login failed:', changed)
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

it('hides the details of every error that other code prints', () => {
  const target = { error: vi.fn(), warn: vi.fn(), log: vi.fn() }
  const { error, warn, log } = target
  hideErrorDetails(target)
  const thrown = Object.assign(new TypeError(SECRET, { cause: new Error(SECRET) }), { code: 'P2002', meta: SECRET })
  target.error(thrown)
  target.warn('⨯', thrown, 5)
  target.log('Ready')
  expect(error.mock.calls[0][0]).toMatch(/^TypeError P2002\n\s+at .*log-error\.test\.ts/)
  expect(warn).toHaveBeenCalledWith('⨯', expect.stringMatching(/^TypeError P2002\n/), 5)
  expect(log).toHaveBeenCalledWith('Ready')
  expect(JSON.stringify([...error.mock.calls, ...warn.mock.calls])).not.toContain('e46e1d77')
})
