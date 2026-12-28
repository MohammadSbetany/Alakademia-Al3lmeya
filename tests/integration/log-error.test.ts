import { afterEach, expect, it, vi } from 'vitest'
import { onRequestError } from '@/instrumentation'
import { db } from '@/lib/db'
import { logUnexpectedError } from '@/lib/security'

// Looks like a line of a stack, which the log keeps
const VALUE = 'x\n    at secret-value'

afterEach(() => {
  vi.restoreAllMocks()
})

it.each<[string, () => Promise<unknown>]>([
  ['a wrong query', () => db.user.findFirst({ where: { phoneNumber: VALUE, unknown: VALUE } as never })],
  ['a value that the database refuses', () => db.user.findFirst({ where: { id: VALUE } })],
  ['a raw query', () => db.$queryRaw`SELECT ${VALUE}::int`],
])('the real error of Prisma for %s contains the value, but the log does not', async (_case, run) => {
  const error = await run().then(
    () => expect.unreachable(),
    (thrown: Error) => thrown
  )
  expect(error.stack).toContain('secret-value')

  const print = vi.spyOn(console, 'error').mockImplementation(() => {})
  logUnexpectedError('Test:', error)
  const logged = print.mock.calls.flat().join('\n')
  expect(logged).toMatch(/^Test: PrismaClient\w+Error .*\n\s+at .*client\.js/)
  expect(logged).not.toContain('secret-value')
})

it('an error of a request is logged with the pattern of its route, never with the address that was asked for', () => {
  const print = vi.spyOn(console, 'error').mockImplementation(() => {})
  const request = { path: '/exams/0193b1f0-1111-7000-8000-000000000001?phone=0599123456&t=secret-value', method: 'GET', headers: { cookie: 'session=secret-value' } }
  onRequestError(new Error(VALUE), request, {
    routerKind: 'App Router', routePath: '/exams/[id]', routeType: 'render', renderSource: 'react-server-components', revalidateReason: undefined,
  })
  expect(print.mock.calls).toEqual([['The error was in the render /exams/[id] (GET)']])
})
