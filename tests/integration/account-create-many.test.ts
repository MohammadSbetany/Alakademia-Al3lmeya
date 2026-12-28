import { clearCookies, redirectOf, setCookieHeader } from './setup/next-mocks'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccount, createManyAccounts } from '@/app/actions/account-management'
import { loginUser } from '@/app/actions/auth'
import CreateManyAccountsPage from '@/app/admin/accounts/create-many/page'
import { MAX_PASTED_ACCOUNTS } from '@/lib/accounts/paste'
import { recordAuditLogs } from '@/lib/audit'
import { db } from '@/lib/db'
import { findTakenIdNumbers } from '@/lib/db/queries/users'
import { computeIdNumberHmac } from '@/lib/security'
import { waitingForLocks } from './setup/locks'
import { itIsOnlyForAdmins, logIn, logInAs } from './setup/log-in'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'
import { arabicDigits, comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

vi.mock('@/lib/audit', { spy: true })
vi.mock('@/lib/db/queries/users', { spy: true })

const answers: unknown[] = []
let output: unknown[]

const row = ({ phoneNumber, idNumber }: Person, name = 'مريم أحمد') => [name, phoneNumber, idNumber].join('\t')

async function submit(lines: string[] | string, role = 'STUDENT') {
  const answer = await createManyAccounts(formData({ text: typeof lines === 'string' ? lines : lines.join('\r\n'), role }))
  answers.push(answer)
  return answer
}
const made = (created: number[], taken: number[] = []) => ({ success: true, data: { created, taken } })

const saved = ({ idNumber }: Person) => db.user.findUnique({ where: { idNumberHmac: computeIdNumberHmac(idNumber) } })
const people = (count: number) => Array.from({ length: count }, () => newPerson())
const counts = async () => [await db.user.count(), await db.auditLog.count()]
const entriesOf = (userId: string) => db.auditLog.findMany({ where: { userId, action: 'account_created' } })

beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  output = captureOutput()
})
beforeEach(clearCookies)
afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('creating many accounts', () => {
  it.each(['TEACHER', 'STUDENT'] as const)('saves every %s with one audit entry each, and they can log in', async (role) => {
    const admin = await logInAs('ADMIN')
    const [first, second] = people(2)
    const cookie = setCookieHeader()
    const answer = await submit([
      'الاسم\tرقم الهاتف\tرقم الهوية', '', row(first, '  مريم \u00a0 أحمد '),
      `علي, أبو بكر,${arabicDigits(second.phoneNumber)},${arabicDigits(second.idNumber)}`,
    ], role)
    // Only numbers of lines
    expect(answer).toEqual(made([3, 4]))
    expect(setCookieHeader()).toBe(cookie)

    const users = [await saved(first), await saved(second)]
    expect(users).toMatchObject([
      { fullName: 'مريم أحمد', phoneNumber: first.phoneNumber, idNumberLast4: first.idNumber.slice(-4), role, deactivatedAt: null },
      { fullName: 'علي, أبو بكر', phoneNumber: second.phoneNumber, idNumberLast4: second.idNumber.slice(-4), role, deactivatedAt: null },
    ])
    const entries = await entriesOf(admin.id)
    expect(entries.map(({ details }) => details)).toEqual(expect.arrayContaining(
      users.map((user) => ({ accountId: user!.id, name: user!.fullName, role }))
    ))
    expect(entries).toHaveLength(2)
    expect(entries.every(({ ipAddress }) => ipAddress === admin.ipAddress)).toBe(true)

    clearCookies()
    comeFrom(second.ipAddress)
    const { phoneNumber, idNumber } = second
    expect(await redirectOf(() => loginUser(null, formData({ phoneNumber, idNumber })))).toBe(`/${role.toLowerCase()}/dashboard`)
  })

  it('creates the right lines only, and says of the others nothing but that an ID number is taken', async () => {
    const admin = await logInAs('ADMIN')
    const [active, inactive, hidden, good, twice, wrong] = people(6)
    await createUser(active)
    await createUser(hidden)
    await createUser(inactive, { deactivated: true })
    const answer = await submit([
      row(active), row(inactive), row(good), row(twice), row(twice, 'علي'), 'سعاد',
      // Also taken, but the line is wrong anyway. The answer does not tell it
      row(hidden, '123'), row({ ...wrong, phoneNumber: '12' }),
    ])
    expect(answer).toEqual(made([3], [1, 2]))
    expect(await entriesOf(admin.id)).toHaveLength(1)
    expect([await saved(twice), await saved(wrong)]).toEqual([null, null])
    // Corrected, they are sent again
    expect(await submit([row(active), row(twice), row(wrong)])).toEqual(made([2, 3], [1]))
  })

  it('does not say that a phone number has an account, as the form for one account', async () => {
    await logInAs('ADMIN')
    const parent = newPerson()
    await createUser(parent)
    const [first, second] = people(2).map((child) => ({ ...child, phoneNumber: parent.phoneNumber }))
    expect(await submit([row(first), row(second)])).toEqual(made([1, 2]))
  })

  it('creates nobody twice when the same text comes again, or many times at once', async () => {
    const admin = await logInAs('ADMIN')
    const text = people(5).map((person) => row(person))
    const results = await Promise.all(Array.from({ length: 4 }, () => submit(text)))
    const all = [1, 2, 3, 4, 5]
    expect(results.filter((answer) => answer.success && answer.data.created.length === 5)).toEqual([made(all)])
    expect(results.filter((answer) => answer.success && answer.data.taken.length === 5)).toEqual(Array(3).fill(made([], all)))
    expect(await submit(text)).toEqual(made([], all))
    expect(await entriesOf(admin.id)).toHaveLength(5)
  })

  it('works when two admins send the same people at once, in another order', async () => {
    const same = people(20)
    const [one, two] = [await logInAs('ADMIN'), await logInAs('ADMIN')]
    const { createManyAccounts: create } = await import('@/lib/accounts')
    const send = (admin: { id: string }, list: Person[]) =>
      create({ id: admin.id, ipAddress: null }, { text: list.map((person) => row(person)).join('\n'), role: 'STUDENT' })
    const results = await Promise.all([send(one, same), send(two, [...same].reverse())])
    const data = results.map((answer) => (answer.success ? answer.data : null)!)
    expect(data[0].created.length + data[1].created.length).toBe(20)
    expect(data[0].taken.length + data[1].taken.length).toBe(20)
    expect((await entriesOf(one.id)).length + (await entriesOf(two.id)).length).toBe(20)
  })

  it('looks again when another request took an ID number after the look', async () => {
    const admin = await logInAs('ADMIN')
    const [stolen, other] = people(2)
    const look = vi.mocked(findTakenIdNumbers)
    const real = look.getMockImplementation() ?? (await vi.importActual<typeof import('@/lib/db/queries/users')>('@/lib/db/queries/users')).findTakenIdNumbers
    look.mockImplementationOnce(async (tx, hmacs) => {
      const found = await real(tx, hmacs)
      await createUser(stolen)
      return found
    })
    expect(await submit([row(stolen), row(other)])).toEqual(made([2], [1]))
    expect(await entriesOf(admin.id)).toHaveLength(1)
  })

  it('creates 300 at once, and refuses more', async () => {
    const admin = await logInAs('ADMIN')
    const many = people(MAX_PASTED_ACCOUNTS + 1).map((person) => row(person))
    const before = await counts()
    expect(await submit(many)).toEqual({ success: false, error: 'accounts.many.tooMany' })
    expect(await counts()).toEqual(before)
    const answer = await submit(many.slice(0, -1))
    expect(answer.success && answer.data.created).toHaveLength(MAX_PASTED_ACCOUNTS)
    expect(await entriesOf(admin.id)).toHaveLength(MAX_PASTED_ACCOUNTS)
  })

  it.each<[string, string | null, string, object]>([
    ['an empty text', '', 'STUDENT', { error: 'accounts.many.empty' }],
    ['a long text', 'ا'.repeat(60_001), 'STUDENT', { error: 'accounts.many.tooLong' }],
    ['a very long text', 'ا'.repeat(200_000), 'STUDENT', { error: 'accounts.many.tooLong' }],
    ...['', 'ADMIN', 'admin', 'constructor'].map((role): [string, null, string, object] =>
      [`the role "${role}"`, null, role, { error: 'account.roleInvalid', field: 'role' }]),
  ])('refuses %s', async (_case, text, role, problem) => {
    await logInAs('ADMIN')
    const before = await counts()
    expect(await submit(text ?? row(newPerson()), role)).toEqual({ success: false, ...problem })
    expect(await counts()).toEqual(before)
  })

  it('refuses what is not a form, and a file', async () => {
    await logInAs('ADMIN')
    const before = await counts()
    const form = formData({ role: 'STUDENT' })
    form.set('text', new File([row(newPerson())], 'x'))
    for (const input of [undefined, { text: row(newPerson()), role: 'STUDENT' }, new FormData(), form]) {
      const answer = await createManyAccounts(input as FormData)
      answers.push(answer)
      expect(answer).toMatchObject({ success: false })
    }
    expect(await counts()).toEqual(before)
  })

  it('saves nothing when the audit entries fail, and logs no details', async () => {
    await logInAs('ADMIN')
    const text = people(3).map((person) => row(person))
    const before = await counts()
    vi.mocked(recordAuditLogs).mockRejectedValueOnce(new Error(`failed for ${text[1]}`))
    expect(await submit(text)).toEqual({ success: false, error: 'auth.busy' })
    expect(await counts()).toEqual(before)
    expect(await submit(text)).toEqual(made([1, 2, 3]))
  })

  it('refuses an admin who is deactivated while the request runs', async () => {
    const admin = await logInAs('ADMIN')
    const person = newPerson()
    let answer: Promise<unknown> | undefined
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: admin.id }, data: { deactivatedAt: new Date() } })
      answer = submit([row(person)])
      await waitingForLocks(1)
    })
    expect(await answer).toEqual({ success: false, error: 'auth.sessionExpired' })
    expect(await saved(person)).toBeNull()
  })

  it('gives a line the same answer as the form for one account', async () => {
    const admin = await logInAs('ADMIN')
    const [one, taken] = people(2)
    await createUser(taken)
    const alone = async (person: Person) =>
      (await createAccount(null, formData({ fullName: 'علي', role: 'STUDENT', phoneNumber: person.phoneNumber, idNumber: person.idNumber }))).success
    expect(await alone(taken)).toBe(false)
    expect(await submit([row(taken)])).toEqual(made([], [1]))
    expect(await submit([row(one)])).toEqual(made([1]))
    expect(await alone(one)).toBe(false)
    await logIn(admin.id)
  })

  describe('access', () => {
    const person = newPerson()
    itIsOnlyForAdmins(() => submit([row(person)]), async () => expect(await saved(person)).toBeNull())
  })
})

describe('the page', () => itIsOnlyForAdmins(CreateManyAccountsPage))

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in the output, the answers and the audit log', async () => {
  expect(answers.length).toBeGreaterThan(20)
  await expectNoSecrets([...output, ...answers], { idNumbers })
})
