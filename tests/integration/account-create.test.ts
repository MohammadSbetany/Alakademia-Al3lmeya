import { clearCookies, redirectOf } from './setup/next-mocks'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccount } from '@/app/actions/account-management'
import { loginUser } from '@/app/actions/auth'
import CreateAccountPage from '@/app/admin/accounts/create/page'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { waitingForLocks } from './setup/locks'
import { itIsOnlyForAdmins, logInAs } from './setup/log-in'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'
import { arabicDigits, comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

vi.mock('@/lib/audit', { spy: true })

const TAKEN = { success: false, error: 'account.idNumberTaken', field: 'idNumber' }
const answers: unknown[] = []
let output: unknown[]

async function submit(person: Person, changes: Record<string, string> = {}) {
  const { phoneNumber, idNumber } = person
  const form = formData({ fullName: 'مريم أحمد', phoneNumber, idNumber, role: 'STUDENT', ...changes })
  const answer = await createAccount(null, form)
  answers.push(answer)
  return answer
}

const saved = (idNumber: string) =>
  db.user.findUnique({
    where: { idNumberHmac: computeIdNumberHmac(idNumber) },
    include: { session: true },
  })
const counts = async () => [await db.user.count(), await db.auditLog.count()]

beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  output = captureOutput()
})
beforeEach(clearCookies)
afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('creating an account', () => {
  it('refuses a name that nobody can have typed, before the slow part', async () => {
    await logInAs('ADMIN')
    const start = performance.now()
    const answer = await submit(newPerson(), { fullName: `ا${'\u0651\u064E'.repeat(150_000)}` })
    expect(answer).toMatchObject({ success: false })
    // It was two minutes, in which the server answered nobody
    expect(performance.now() - start).toBeLessThan(5_000)
  })

  it.each(['TEACHER', 'STUDENT'] as const)('saves a %s, who can log in immediately', async (role) => {
    const admin = await logInAs('ADMIN')
    const person = newPerson()
    const answer = await submit(person, { role, fullName: '  مريم \u00a0 أحمد ' })
    // The answer does not repeat the numbers
    expect(answer).toEqual({ success: true, data: { fullName: 'مريم أحمد' } })

    const user = await saved(person.idNumber)
    expect(user).toMatchObject({
      fullName: 'مريم أحمد',
      phoneNumber: person.phoneNumber,
      idNumberLast4: person.idNumber.slice(-4),
      role,
      deactivatedAt: null,
      session: null,
    })
    const [entry, ...others] = await db.auditLog.findMany({ where: { userId: admin.id } })
    expect(others).toEqual([])
    expect(entry).toMatchObject({ action: 'account_created', ipAddress: admin.ipAddress })
    expect(entry.details).toEqual({ accountId: user!.id, name: 'مريم أحمد', role })

    clearCookies()
    comeFrom(person.ipAddress)
    const { phoneNumber, idNumber } = person
    const path = await redirectOf(() => loginUser(null, formData({ phoneNumber, idNumber })))
    expect(path).toBe(`/${role.toLowerCase()}/dashboard`)
  })

  it('accepts Arabic digits and other phone formats, and keeps the zeros at the start', async () => {
    await logInAs('ADMIN')
    const person = newPerson()
    await submit(person, {
      phoneNumber: arabicDigits(`+970 ${person.phoneNumber.slice(1, 4)}-${person.phoneNumber.slice(4)}`),
      idNumber: ` ${arabicDigits(person.idNumber)} `,
    })
    expect(person.idNumber).toMatch(/^0/)
    expect(await saved(person.idNumber)).toMatchObject({ phoneNumber: person.phoneNumber })
  })

  it('accepts a phone number that another account has', async () => {
    await logInAs('ADMIN')
    const parent = newPerson()
    const child = newPerson({ phoneNumber: parent.phoneNumber })
    expect(await submit(parent)).toMatchObject({ success: true })
    expect(await submit(child)).toMatchObject({ success: true })
  })

  it('refuses an ID number that is taken, also by a deactivated account', async () => {
    const [active, inactive] = [newPerson(), newPerson()]
    await createUser(active)
    await createUser(inactive, { deactivated: true })
    await logInAs('ADMIN')
    const before = await counts()
    expect(await submit(active, { phoneNumber: '0599999999' })).toEqual(TAKEN)
    expect(await submit(inactive, { idNumber: arabicDigits(inactive.idNumber) })).toEqual(TAKEN)
    expect(await counts()).toEqual(before)
  })

  it('saves one account when requests with the same ID number arrive in parallel', async () => {
    await logInAs('ADMIN')
    const person = newPerson()
    const results = await Promise.all(Array.from({ length: 6 }, () => submit(person)))
    expect(results.filter(({ success }) => success)).toHaveLength(1)
    expect(results.filter(({ success }) => !success)).toEqual(Array(5).fill(TAKEN))
    const { id } = (await saved(person.idNumber))!
    const created = await db.auditLog.findMany({ where: { action: 'account_created' } })
    expect(created.filter(({ details }) => (details as { accountId: string }).accountId === id)).toHaveLength(1)
  })

  it.each([
    ['fullName', '', 'account.nameInvalid'],
    ['fullName', ' \u200f ', 'account.nameInvalid'],
    ['fullName', '0599123456', 'account.nameInvalid'],
    ['fullName', 'ا'.repeat(101), 'account.nameInvalid'],
    // A name is in lists and in the audit log, so an ID or phone number must not get into it
    ['fullName', 'مريم أحمد 123456789', 'account.nameInvalid'],
    ['fullName', 'مريم ١٢٣٤٥٦٧٨٩', 'account.nameInvalid'],
    ['fullName', 'مريم 0599-123 456', 'account.nameInvalid'],
    // A name that nobody can see: a filler that Unicode calls a letter, and signs without a shape
    ['fullName', '\u3164', 'account.nameInvalid'],
    ['fullName', '\u115f\u2060\u00ad\u200d', 'account.nameInvalid'],
    // A number with invisible signs between its digits is still a number
    ['fullName', `مريم ${[...'0599123456'].join('\u2060')}`, 'account.nameInvalid'],
    ['fullName', `مريم ${[...'0599123456'].join('\u200d')}`, 'account.nameInvalid'],
    ['phoneNumber', '', 'account.phoneInvalid'],
    ['phoneNumber', '0699123456', 'account.phoneInvalid'],
    ['idNumber', '', 'account.idNumberInvalid'],
    ['idNumber', '12345678', 'account.idNumberInvalid'],
    ['idNumber', '1234567890', 'account.idNumberInvalid'],
    ['idNumber', '12345 678', 'account.idNumberInvalid'],
    ['role', '', 'account.roleInvalid'],
    ['role', 'ADMIN', 'account.roleInvalid'],
    ['role', 'admin', 'account.roleInvalid'],
    ['role', 'constructor', 'account.roleInvalid'],
  ])('refuses the %s "%s"', async (field, value, error) => {
    await logInAs('ADMIN')
    const before = await counts()
    expect(await submit(newPerson(), { [field]: value })).toEqual({ success: false, error, field })
    expect(await counts()).toEqual(before)
  })

  it('refuses missing fields and files, and ignores fields that are not in the form', async () => {
    await logInAs('ADMIN')
    const nameInvalid = { success: false, error: 'account.nameInvalid', field: 'fullName' }
    expect(await createAccount(null, new FormData())).toEqual(nameInvalid)
    const form = new FormData()
    form.set('fullName', new File(['x'], 'x'))
    expect(await createAccount(null, form)).toEqual(nameInvalid)

    const person = newPerson()
    const id = '11111111-1111-4111-8111-111111111111'
    await submit(person, { id, idNumberHmac: 'x', deactivatedAt: '2026-01-01' })
    const user = await saved(person.idNumber)
    expect(user).toMatchObject({ deactivatedAt: null })
    expect(user!.id).not.toBe(id)
  })

  it('saves nothing when the audit entry fails, and logs no details', async () => {
    await logInAs('ADMIN')
    const person = newPerson()
    const before = await counts()
    vi.mocked(recordAuditLog).mockRejectedValueOnce(new Error(`failed for ${person.idNumber}`))
    expect(await submit(person)).toEqual({ success: false, error: 'auth.busy' })
    expect(await counts()).toEqual(before)
    expect(await submit(person)).toMatchObject({ success: true })
  })

  it('refuses an admin who is deactivated while the request runs', async () => {
    const admin = await logInAs('ADMIN')
    const person = newPerson()
    let answer: Promise<unknown> | undefined
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: admin.id }, data: { deactivatedAt: new Date() } })
      answer = submit(person)
      // The session is still valid for this request, which now waits for the row
      await waitingForLocks(1)
    })
    expect(await answer).toEqual({ success: false, error: 'auth.sessionExpired' })
    expect(await saved(person.idNumber)).toBeNull()
  })

  describe('access', () => {
    const person = newPerson()
    itIsOnlyForAdmins(
      () => submit(person),
      async () => expect(await saved(person.idNumber)).toBeNull()
    )
  })
})

describe('the page', () => itIsOnlyForAdmins(CreateAccountPage))

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in the output and the audit log', async () => {
  expect(answers.length).toBeGreaterThan(20)
  await expectNoSecrets([...output, ...answers], { idNumbers })
})
