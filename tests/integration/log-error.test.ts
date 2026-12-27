import { afterEach, expect, it, vi } from 'vitest'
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
