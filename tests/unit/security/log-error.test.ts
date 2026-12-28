import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hideErrorDetails, logUnexpectedError } from '@/lib/security'
import { isInsideNext } from '@/lib/security/log-error'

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

  // Node.js makes the stack when it is read first, so the error above has a stack with the new message. This one was read
  // before the change: nobody knows where its old message ends, and the whole stack is left out
  const read = new Error('x\n    at e46e1d77')
  expect(read.stack).toContain('e46e1d77')
  read.message = 'other'
  vi.mocked(console.error).mockClear()
  logUnexpectedError('Login failed:', read)
  expect(logged()).toBe('Login failed: Error ')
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

it('the server protects its whole log in production, and leaves it whole for a developer', async () => {
  const { protectLog } = await import('@/instrumentation-node')
  for (const method of ['warn', 'log'] as const) vi.spyOn(console, method).mockImplementation(() => {})
  const prints = { error: console.error, warn: console.warn, log: console.log }
  const printed = () => JSON.stringify(Object.values(prints).map((print) => vi.mocked(print).mock.calls))
  const thrown = Object.assign(new Error(SECRET), { meta: SECRET })
  try {
    vi.stubEnv('NODE_ENV', 'development')
    protectLog()
    expect([console.error, console.warn, console.log]).toEqual(Object.values(prints))

    vi.stubEnv('NODE_ENV', 'production')
    protectLog()
    for (const method of ['error', 'warn', 'log'] as const) console[method]('⨯', thrown)
    expect(printed()).toContain('log-error.test.ts')
    expect(printed()).not.toContain('e46e1d77')
  } finally {
    Object.assign(console, prints)
    vi.unstubAllEnvs()
  }
})

const NEXT = '    at t0 (/site/node_modules/next/dist/compiled/next-server/app-page-turbo.runtime.prod.js:17:12669)'
const BUNDLED = '    at async l (/site/.next/server/chunks/ssr/node_modules_next_dist_1tvl46c87-b1a._.js:1:11402)'
const NODE = '    at JSON.parse (<anonymous>)\n    at Writable.end (node:internal/streams/writable:845:5)'
const withPlaces = (...places: string[]) => Object.assign(new Error('x'), { stack: ['Error: x', ...places].join('\n') })

it.each<[string, boolean, unknown]>([
  ['only Next.js', true, withPlaces(NODE, NEXT, BUNDLED)],
  ['our own code', false, withPlaces(NODE, '    at t (/site/.next/server/chunks/ssr/_0bs9ifmiifhnq._.js:2:913)', NEXT)],
  ['our own code, called by Next.js and calling it', false, withPlaces(NEXT, '    at t (/site/.next/server/chunks/ssr/_0bs9ifmiifhnq._.js:2:913)', NEXT)],
  ['another package', false, withPlaces('    at a (/site/node_modules/@prisma/client/runtime/client.js:1:1)', NEXT)],
  ['a package with a similar name', false, withPlaces('    at a (/site/node_modules/next-dist/index.js:1:1)')],
  ['only Node.js, for example a storage that cannot be reached', false, withPlaces(NODE)],
  ['no place', false, withPlaces()],
  ['no error', false, 'x'],
])('knows an error inside Next.js: %s', (_case, inside, error) => {
  expect(isInsideNext(error)).toBe(inside)
})

it('writes an error inside Next.js in one line, at most once a minute', () => {
  vi.useFakeTimers()
  try {
    const target = { error: vi.fn(), warn: vi.fn(), log: vi.fn() }
    const { error } = target
    hideErrorDetails(target)
    for (let i = 0; i < 5; i++) target.error('⨯', withPlaces(NODE, NEXT, BUNDLED))
    expect(error).toHaveBeenCalledOnce()
    expect(error.mock.calls[0][0]).not.toContain('\n')
    vi.advanceTimersByTime(60_000)
    target.error('⨯', withPlaces(NODE, NEXT, BUNDLED))
    expect(error).toHaveBeenCalledTimes(2)
    for (let i = 0; i < 3; i++) target.error('⨯', withPlaces(NODE))
    expect(error).toHaveBeenCalledTimes(5)
  } finally {
    vi.useRealTimers()
  }
})
