import { clearCookies, redirectOf } from './setup/next-mocks'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccount, editAccount } from '@/app/actions/account-management'
import { loginUser } from '@/app/actions/auth'
import CreateAccountPage from '@/app/admin/accounts/create/page'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { computeIdNumberHmac, normalizeIdNumber, normalizePhoneNumber } from '@/lib/security'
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
    // A passport number, and a phone number of another country
    ['fullName', 'مريم KB123456', 'account.nameInvalid'],
    ['fullName', 'مريم +962.79.123.4567', 'account.nameInvalid'],
    // A name that nobody can see: a filler that Unicode calls a letter, and signs without a shape
    ['fullName', '\u3164', 'account.nameInvalid'],
    ['fullName', '\u115f\u2060\u00ad\u200d', 'account.nameInvalid'],
    // A number with invisible signs between its digits is still a number
    ['fullName', `مريم ${[...'0599123456'].join('\u2060')}`, 'account.nameInvalid'],
    ['fullName', `مريم ${[...'0599123456'].join('\u200d')}`, 'account.nameInvalid'],
    ['phoneNumber', '', 'account.phoneInvalid'],
    ['phoneNumber', '0699123456', 'account.phoneInvalid'],
    ['idNumber', '', 'account.idNumberInvalid'],
    ['phoneNumber', '0791234567', 'account.phoneInvalid'],
    ['phoneNumber', '+9720599123456', 'account.phoneInvalid'],
    // The secret of the account: also admin cannot make it shorter
    ['idNumber', '1234', 'account.idNumberInvalid'],
    ['idNumber', '123 45', 'account.idNumberInvalid'],
    ['idNumber', '1'.repeat(21), 'account.idNumberInvalid'],
    ['idNumber', 'أ1234567', 'account.idNumberInvalid'],
    ['role', '', 'account.roleInvalid'],
    // An admin needs a confirmation: see "creating an admin"
    ['role', 'admin', 'account.roleInvalid'],
    ['role', 'constructor', 'account.roleInvalid'],
  ])('refuses the %s "%s"', async (field, value, error) => {
    await logInAs('ADMIN')
    const before = await counts()
    expect(await submit(newPerson(), { [field]: value })).toEqual({ success: false, error, field })
    expect(await counts()).toEqual(before)
  })

  describe('with a number of another form', () => {
    type Answer = Awaited<ReturnType<typeof createAccount>>
    const send = (person: Person, changes: Record<string, string> = {}, confirmed: string[] = []) => {
      const { phoneNumber, idNumber } = person
      const form = formData({ fullName: 'مريم أحمد', phoneNumber, idNumber, role: 'STUDENT', ...changes })
      for (const fingerprint of confirmed) form.append('confirmed', fingerprint)
      return createAccount(null, form)
    }
    const warningsOf = (answer: Answer) => {
      if (answer.success || !('warnings' in answer)) throw new Error('No warnings')
      return { codes: answer.warnings.flatMap((g) => g.warnings.map((w) => w.code)), seen: answer.warnings.map((g) => g.fingerprint) }
    }
    const created = (accountId: string) => db.auditLog.findMany({ where: { action: 'account_created', details: { path: ['accountId'], equals: accountId } } })

    it.each([
      ['a phone number of another country', { phoneNumber: '+962 79 555 0001' }, ['W57']],
      ['a passport', { idNumber: 'a 7654321' }, ['W58']],
      ['both', { phoneNumber: '+962 79 555 0002', idNumber: '1234567890' }, ['W57', 'W58']],
    ])('warns about %s, and saves it after the confirmation with the codes in the audit entry', async (_case, changes, codes) => {
      await logInAs('ADMIN')
      const person = { ...newPerson(), ...changes }
      const before = await counts()
      const first = warningsOf(await send(person))
      expect(first.codes).toEqual(codes)
      expect(await counts()).toEqual(before)

      expect(await send(person, {}, first.seen)).toEqual({ success: true, data: { fullName: 'مريم أحمد' } })
      const idNumber = normalizeIdNumber(person.idNumber)!
      const user = (await saved(idNumber))!
      expect(user).toMatchObject({ phoneNumber: normalizePhoneNumber(person.phoneNumber), idNumberLast4: idNumber.slice(-4) })
      const [entry] = await created(user.id)
      expect(entry.details).toEqual({
        accountId: user.id, name: 'مريم أحمد', role: 'STUDENT', warnings: codes.map((code) => ({ code, params: {} })),
      })

      clearCookies()
      comeFrom(newPerson().ipAddress)
      const path = await redirectOf(() => loginUser(null, formData({ phoneNumber: person.phoneNumber, idNumber: person.idNumber })))
      expect(path).toBe('/student/dashboard')
    })

    it('asks again when the confirmation is for another warning, or is no fingerprint', async () => {
      await logInAs('ADMIN')
      const phoneOnly = warningsOf(await send(newPerson({ phoneNumber: '+962795550003' })))
      const passport = newPerson({ idNumber: 'P7654321' })
      const before = await counts()
      for (const confirmed of [phoneOnly.seen, ['yes'], ['x'.repeat(64)]]) {
        expect(warningsOf(await send(passport, {}, confirmed)).codes).toEqual(['W58'])
      }
      expect(await counts()).toEqual(before)
    })

    it('does not ask for a usual number, whatever the form confirms', async () => {
      await logInAs('ADMIN')
      const person = newPerson()
      expect(await send(person, {}, ['x'.repeat(64)])).toMatchObject({ success: true })
      const user = (await saved(person.idNumber))!
      expect((await created(user.id))[0].details).toEqual({ accountId: user.id, name: 'مريم أحمد', role: 'STUDENT' })
    })

    it('refuses the same passport in another way to type it', async () => {
      await logInAs('ADMIN')
      const { seen } = warningsOf(await send(newPerson({ idNumber: 'KD1234567' })))
      expect(await send(newPerson({ idNumber: 'KD1234567' }), {}, seen)).toMatchObject({ success: true })
      expect(await send(newPerson({ idNumber: 'kd 123-4567' }), {}, seen)).toEqual(TAKEN)
    })

    const other = newPerson({ phoneNumber: '+962795550004', idNumber: 'KE1234567' })
    itIsOnlyForAdmins(
      () => send(other),
      async () => expect(await saved('KE1234567')).toBeNull()
    )
  })

  it('the database refuses a number that no login can have', async () => {
    const { phoneNumber, idNumber } = newPerson()
    const data = {
      fullName: 'x', phoneNumber, idNumberHmac: computeIdNumberHmac(idNumber), idNumberLast4: '1234', role: 'STUDENT' as const,
    }
    for (const wrong of ['0791234567', '962791234567', '+962 791234567', '+970599123456', '+0962791234567', '+96279']) {
      await expect(db.user.create({ data: { ...data, phoneNumber: wrong } }), wrong).rejects.toThrow('users_phone')
    }
    for (const wrong of ['12', 'ab12', '123456789', '']) {
      await expect(db.user.create({ data: { ...data, idNumberLast4: wrong } }), wrong).rejects.toThrow('users_last4')
    }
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

describe('creating an admin', () => {
  type Answer = Awaited<ReturnType<typeof createAccount>>
  const NAME = 'مدير ثان'
  const send = (person: Person, confirmed: string[] = [], changes: Record<string, string> = {}) => {
    const { phoneNumber, idNumber } = person
    const form = formData({ fullName: NAME, phoneNumber, idNumber, role: 'ADMIN', ...changes })
    for (const fingerprint of confirmed) form.append('confirmed', fingerprint)
    return createAccount(null, form)
  }
  const warningsOf = (answer: Answer) => {
    if (answer.success || !('warnings' in answer)) throw new Error('No warnings')
    // Without the fingerprints, which look like the value of an ID number
    answers.push(answer.warnings.map((g) => g.warnings))
    return { warnings: answer.warnings.flatMap((g) => g.warnings), seen: answer.warnings.map((g) => g.fingerprint) }
  }
  /** What the page has after its first request. Anybody can calculate it, so it protects nothing against a forged request */
  let seen: string[]
  beforeAll(async () => {
    clearCookies()
    await logInAs('ADMIN')
    seen = warningsOf(await send(newPerson())).seen
  })

  it('saves nothing without the confirmation, or with the one of another person or another warning', async () => {
    await logInAs('ADMIN')
    const person = newPerson()
    const before = await counts()
    const student = { fullName: 'طالب', role: 'STUDENT', phoneNumber: '+962795550009' }
    const others = [
      [], ['yes'], ['x'.repeat(64)],
      warningsOf(await send(person, [], { fullName: 'مدير ثالث' })).seen,
      warningsOf(await send(person, [], student)).seen,
      [...seen, 'x'.repeat(64)],
    ]
    for (const confirmed of others) {
      expect(warningsOf(await send(person, confirmed))).toEqual({ warnings: [{ code: 'W59', params: { name: NAME } }], seen })
    }
    expect(await counts()).toEqual(before)
  })

  it('saves the admin after it, who can log in, and the audit entry says who did it, without a number', async () => {
    const admin = await logInAs('ADMIN')
    const person = newPerson()
    const answer = await send(person, seen)
    answers.push(answer)
    expect(answer).toEqual({ success: true, data: { fullName: NAME } })

    const user = (await saved(person.idNumber))!
    expect(user).toMatchObject({ fullName: NAME, role: 'ADMIN', phoneNumber: person.phoneNumber, deactivatedAt: null, session: null })
    const [entry, ...more] = await db.auditLog.findMany({ where: { userId: admin.id } })
    expect(more).toEqual([])
    expect(entry).toMatchObject({ action: 'admin_created', ipAddress: admin.ipAddress })
    expect(entry.details).toEqual({ accountId: user.id, name: NAME, role: 'ADMIN', warnings: [{ code: 'W59', params: { name: NAME } }] })

    clearCookies()
    comeFrom(person.ipAddress)
    const { phoneNumber, idNumber } = person
    expect(await redirectOf(() => loginUser(null, formData({ phoneNumber, idNumber })))).toBe('/admin/dashboard')
  })

  it('asks once for this and for numbers of another form, and one of them is not enough', async () => {
    await logInAs('ADMIN')
    const person = newPerson({ phoneNumber: '+962795550010', idNumber: 'KF1234567' })
    const before = await counts()
    const all = warningsOf(await send(person, seen))
    expect(all.warnings.map(({ code }) => code)).toEqual(['W59', 'W57', 'W58'])
    expect(all.seen).toHaveLength(1)
    expect(await counts()).toEqual(before)
    expect(await send(person, all.seen)).toMatchObject({ success: true })
    const { id } = (await saved(person.idNumber))!
    const entry = await db.auditLog.findFirstOrThrow({ where: { action: 'admin_created', details: { path: ['accountId'], equals: id } } })
    expect((entry.details as { warnings: { code: string }[] }).warnings.map(({ code }) => code)).toEqual(['W59', 'W57', 'W58'])
  })

  it('saves one admin when requests with the same ID number arrive in parallel', async () => {
    const admin = await logInAs('ADMIN')
    const person = newPerson()
    const results = await Promise.all(Array.from({ length: 6 }, () => send(person, seen)))
    expect(results.filter(({ success }) => success)).toHaveLength(1)
    expect(results.filter(({ success }) => !success)).toEqual(Array(5).fill(TAKEN))
    expect(await db.auditLog.count({ where: { userId: admin.id } })).toBe(1)
  })

  it.each(['is deactivated', 'loses the session'])('saves nothing for an admin who %s while the request runs', async (what) => {
    const admin = await logInAs('ADMIN')
    const person = newPerson()
    let answer: Promise<unknown> | undefined
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: admin.id }, data: { deactivatedAt: what === 'is deactivated' ? new Date() : null } })
      if (what === 'loses the session') await tx.session.deleteMany({ where: { userId: admin.id } })
      answer = send(person, seen)
      await waitingForLocks(1)
    })
    expect(await answer).toEqual({ success: false, error: 'auth.sessionExpired' })
    expect(await saved(person.idNumber)).toBeNull()
  })

  it('saves no admin without an audit entry', async () => {
    await logInAs('ADMIN')
    const person = newPerson()
    vi.mocked(recordAuditLog).mockRejectedValueOnce(new Error(`failed for ${person.idNumber}`))
    expect(await send(person, seen)).toEqual({ success: false, error: 'auth.busy' })
    expect(await saved(person.idNumber)).toBeNull()
  })

  it('an account that exists never becomes one, whatever the form for changes sends', async () => {
    await logInAs('ADMIN')
    const person = newPerson()
    const { id } = await createUser(person)
    const { phoneNumber } = person
    const form = formData({ id, fullName: NAME, phoneNumber, idNumber: '', role: 'ADMIN' })
    for (const fingerprint of seen) form.append('confirmed', fingerprint)
    expect(await editAccount(null, form)).toMatchObject({ success: true })
    expect(await saved(person.idNumber)).toMatchObject({ fullName: NAME, role: 'STUDENT' })
    await expect(db.user.update({ where: { id }, data: { role: 'ADMIN' } })).rejects.toThrow()
  })

  describe('with the confirmation in a forged request', () => {
    const person = newPerson()
    itIsOnlyForAdmins(
      () => send(person, seen),
      async () => expect(await saved(person.idNumber)).toBeNull()
    )
  })
})

describe('the page', () => itIsOnlyForAdmins(CreateAccountPage))

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in the output and the audit log', async () => {
  expect(answers.length).toBeGreaterThan(20)
  await expectNoSecrets([...output, ...answers], { idNumbers })
  // The numbers of another form, which that search does not know
  const written = JSON.stringify([output, await db.auditLog.findMany()])
  expect(written).toContain('W57')
  expect(written).not.toMatch(/7955500|7654321|K[DEF]1234567/i)
})
