import { clearCookies, redirectOf } from './setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { editAccount } from '@/app/actions/account-management'
import { loginUser } from '@/app/actions/auth'
import EditAccountPage from '@/app/admin/accounts/[id]/edit/page'
import * as accounts from '@/lib/accounts'
import { recordAuditLog } from '@/lib/audit'
import { createSession, readSessionCookie, requireAuth, validateSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { waitingForLocks } from './setup/locks'
import { itIsOnlyForAdmins, logIn, logInAs } from './setup/log-in'
import { captureOutput, expectNoSecrets, findSecrets, UUID } from './setup/no-secrets'
import { ownerDb } from './setup/owner-db'
import { arabicDigits, comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

vi.mock('@/lib/audit', { spy: true })

const changeAccount = accounts.editAccount
const SAVED = { success: true, data: null }
const STALE = { success: false, error: 'account.staleData' }
const NAME = 'مستخدم تجريبي' // The name from createUser
let output: unknown[]

async function setUp(options: Parameters<typeof createUser>[1] = {}) {
  const person = newPerson()
  const user = await createUser(person, options)
  clearCookies()
  const admin = await logInAs('ADMIN')
  const submit = (changes: Record<string, string> = {}) =>
    editAccount(null, formData({ id: user.id, fullName: NAME, phoneNumber: person.phoneNumber, idNumber: '', ...changes }))
  return { person, user, admin, submit }
}

const reload = (id: string) => db.user.findUniqueOrThrow({ where: { id } })
const entriesOf = async (adminId: string) =>
  (await db.auditLog.findMany({ where: { userId: adminId }, orderBy: { createdAt: 'asc' } })).map(
    ({ action, details, ipAddress }) => ({ action, details, ipAddress })
  )
const login = ({ phoneNumber, idNumber, ipAddress }: Person) => {
  clearCookies()
  comeFrom(ipAddress)
  return redirectOf(() => loginUser(null, formData({ phoneNumber, idNumber })))
}

beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  output = captureOutput()
})
beforeEach(clearCookies)
afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('editing an account', () => {
  it('saves a new name, with one audit entry', async () => {
    const { user, admin, submit } = await setUp()
    expect(await submit({ fullName: ' نور  الدين ' })).toEqual(SAVED)
    // PostgreSQL makes the text for the search from the name
    const names = { fullName: 'نور الدين', searchName: 'نور الدين' }
    expect(await reload(user.id)).toEqual({ ...user, ...names, updatedAt: expect.any(Date) })
    expect(await entriesOf(admin.id)).toEqual([
      {
        action: 'account_name_updated',
        details: { accountId: user.id, oldName: NAME, newName: 'نور الدين' },
        ipAddress: admin.ipAddress,
      },
    ])
  })

  it('saves a new phone and ID number, which then work for the login, and the old ones do not', async () => {
    const { person, user, admin, submit } = await setUp()
    const next = newPerson()
    expect(await submit({ phoneNumber: `+970${next.phoneNumber.slice(1)}` })).toEqual(SAVED)
    const details = { accountId: user.id }
    expect(await entriesOf(admin.id)).toEqual([
      { action: 'account_phone_updated', details, ipAddress: admin.ipAddress },
    ])
    expect(await login(person)).toBeNull()
    expect(await login({ ...person, phoneNumber: next.phoneNumber })).toBe('/student/dashboard')

    clearCookies()
    await logIn(admin.id)
    comeFrom(admin.ipAddress)
    expect(await submit({ phoneNumber: next.phoneNumber, idNumber: arabicDigits(next.idNumber) })).toEqual(SAVED)
    expect((await entriesOf(admin.id)).slice(1)).toEqual([
      { action: 'account_id_updated', details, ipAddress: admin.ipAddress },
    ])
    expect(await reload(user.id)).toMatchObject({
      idNumberHmac: computeIdNumberHmac(next.idNumber),
      idNumberLast4: next.idNumber.slice(-4),
    })
    expect(await login({ ...person, phoneNumber: next.phoneNumber })).toBeNull()
    expect(await login(next)).toBe('/student/dashboard')
  })

  it('warns about a new number of another form, and never about one that stays', async () => {
    const { person, user, admin, submit } = await setUp()
    const send = async (changes: Record<string, string>, confirmed: string[] = []) => {
      const form = formData({ id: user.id, fullName: NAME, phoneNumber: person.phoneNumber, idNumber: '', ...changes })
      for (const fingerprint of confirmed) form.append('confirmed', fingerprint)
      return editAccount(null, form)
    }
    const codesOf = (answer: Awaited<ReturnType<typeof send>>) =>
      'warnings' in answer ? answer.warnings.flatMap(({ warnings }) => warnings.map(({ code }) => code)) : answer
    const numbers = { phoneNumber: '+962 79 666 0001', idNumber: 'kf1234567' }

    const first = await send({ ...numbers, fullName: 'اسم جديد' })
    expect(codesOf(first)).toEqual(['W57', 'W58'])
    // Nothing is saved, also not the name
    expect(await reload(user.id)).toEqual(user)
    expect(await entriesOf(admin.id)).toEqual([])

    const seen = 'warnings' in first ? first.warnings.map(({ fingerprint }) => fingerprint) : []
    expect(await send(numbers, seen)).toEqual(SAVED)
    expect(await reload(user.id)).toMatchObject({
      phoneNumber: '+962796660001', idNumberHmac: computeIdNumberHmac('KF1234567'), idNumberLast4: '4567',
    })
    const entries = (await entriesOf(admin.id)).map(({ action, details }) => ({ action, details }))
    expect(entries).toHaveLength(2)
    expect(entries).toEqual(expect.arrayContaining([
      { action: 'account_phone_updated', details: { accountId: user.id, warnings: [{ code: 'W57', params: {} }] } },
      { action: 'account_id_updated', details: { accountId: user.id, warnings: [{ code: 'W58', params: {} }] } },
    ]))
    // Both stay, so there is no question about them
    expect(await submit({ ...numbers, fullName: 'اسم جديد' })).toEqual(SAVED)
    expect(await login({ ...person, ...numbers })).toBe('/student/dashboard')
  })

  it('writes one entry for each changed field, and none when nothing changed', async () => {
    const { person, user, admin, submit } = await setUp()
    // The same values in another form are not a change
    const same = { fullName: ` ${NAME}\u200f`, phoneNumber: arabicDigits(person.phoneNumber), idNumber: person.idNumber }
    expect(await submit(same)).toEqual(SAVED)
    expect(await reload(user.id)).toEqual(user)
    expect(await entriesOf(admin.id)).toEqual([])

    const { phoneNumber, idNumber } = newPerson()
    expect(await submit({ fullName: 'اسم جديد', phoneNumber, idNumber })).toEqual(SAVED)
    const actions = (await entriesOf(admin.id)).map(({ action }) => action).sort()
    expect(actions).toEqual(['account_id_updated', 'account_name_updated', 'account_phone_updated'])
  })

  it('ignores a role, an HMAC and a status that were added by hand', async () => {
    const { user, submit } = await setUp()
    const added = { role: 'ADMIN', deactivatedAt: '2026-01-01', idNumberHmac: 'x' }
    expect(await submit({ fullName: 'اسم جديد', ...added })).toEqual(SAVED)
    const names = { fullName: 'اسم جديد', searchName: 'اسم جديد' }
    expect(await reload(user.id)).toEqual({ ...user, ...names, updatedAt: expect.any(Date) })
  })

  it('works for deactivated accounts and for the own account', async () => {
    const { user, admin, submit } = await setUp({ deactivated: true })
    expect(await submit({ fullName: 'اسم جديد' })).toEqual(SAVED)
    expect((await reload(user.id)).deactivatedAt).toEqual(user.deactivatedAt)
    expect(await submit({ id: admin.id, fullName: 'اسم المدير' })).toEqual(SAVED)
    expect((await reload(admin.id)).fullName).toBe('اسم المدير')
  })

  it.each([
    ['fullName', '', 'account.nameInvalid'],
    ['fullName', 'ا'.repeat(101), 'account.nameInvalid'],
    ['fullName', 'مريم 123456789', 'account.nameInvalid'],
    ['phoneNumber', '12', 'account.phoneInvalid'],
    ['idNumber', '12345', 'account.idNumberInvalid'],
  ])('refuses the %s "%s" and changes nothing', async (field, value, error) => {
    const { user, admin, submit } = await setUp()
    const others = { fullName: 'اسم جديد', phoneNumber: '0599999999' }
    expect(await submit({ ...others, [field]: value })).toEqual({ success: false, error, field })
    expect(await reload(user.id)).toEqual(user)
    expect(await entriesOf(admin.id)).toEqual([])
  })

  it('refuses the ID number of another account, and does not save the other fields', async () => {
    const other = newPerson()
    await createUser(other, { deactivated: true })
    const { user, admin, submit } = await setUp()
    const taken = { success: false, error: 'account.idNumberTaken', field: 'idNumber' }
    expect(await submit({ fullName: 'اسم جديد', idNumber: other.idNumber })).toEqual(taken)
    expect(await reload(user.id)).toEqual(user)
    expect(await entriesOf(admin.id)).toEqual([])
  })

  it('gives one ID number to one account when two are edited in parallel', async () => {
    const [first, second] = [await setUp(), await setUp()]
    const { idNumber } = newPerson()
    const answers = await Promise.all([first.submit({ idNumber }), second.submit({ idNumber })])
    expect(answers.map(({ success }) => success).sort()).toEqual([false, true])
    expect(await db.user.count({ where: { idNumberHmac: computeIdNumberHmac(idNumber) } })).toBe(1)
  })

  it.each(['', 'x', "' OR 1=1", '11111111-1111-4111-8111-111111111111'])('refuses the unknown ID "%s"', async (id) => {
    const { admin, submit } = await setUp()
    expect(await submit({ id, fullName: 'اسم جديد' })).toEqual(STALE)
    expect(await entriesOf(admin.id)).toEqual([])
  })

  it('saves nothing when the last audit entry fails', async () => {
    const { user, admin, submit } = await setUp()
    const { phoneNumber, idNumber } = newPerson()
    const { recordAuditLog: real } = await vi.importActual<typeof import('@/lib/audit')>('@/lib/audit')
    vi.mocked(recordAuditLog)
      .mockImplementationOnce(real)
      .mockRejectedValueOnce(new Error(`failed for ${phoneNumber} ${idNumber}`))
    expect(await submit({ fullName: 'اسم', phoneNumber, idNumber })).toEqual({ success: false, error: 'auth.busy' })
    expect(await reload(user.id)).toEqual(user)
    expect(await entriesOf(admin.id)).toEqual([])
  })

  // Two admins open the page. Without this check, the second one brings back the old login without knowing it.
  it('refuses an old page that would undo the change of another admin', async () => {
    const { person, user, admin, submit } = await setUp()
    const shown = { shownName: NAME, shownPhone: person.phoneNumber }
    const next = newPerson().phoneNumber
    expect(await submit({ ...shown, phoneNumber: next })).toEqual(SAVED)

    expect(await submit({ ...shown, fullName: 'اسم جديد' })).toEqual(STALE)
    expect(await reload(user.id)).toMatchObject({ fullName: NAME, phoneNumber: next })
    expect(await login(person)).toBeNull()
    clearCookies()
    await logIn(admin.id)
    // The same change again, for example when the first answer was lost
    expect(await submit({ ...shown, phoneNumber: next })).toEqual(SAVED)
    expect(await submit({ shownName: NAME, shownPhone: next, phoneNumber: next, fullName: 'اسم جديد' })).toEqual(SAVED)
    expect(await submit({ ...shown, phoneNumber: next })).toEqual(STALE) // The name
  })

  it('does not deadlock when two admins change the ID numbers of each other', async () => {
    const [a, b] = [await logInAs('ADMIN'), await logInAs('ADMIN')]
    const edit = async (adminId: string, id: string) => {
      const { phoneNumber, idNumber } = newPerson()
      return changeAccount({ id: adminId, ipAddress: null }, { id, fullName: NAME, phoneNumber, idNumber })
    }
    for (let round = 0; round < 15; round++) {
      expect(await Promise.all([edit(a.id, b.id), edit(b.id, a.id)])).toEqual([SAVED, SAVED])
    }
  })

  describe('access', () => {
    let id = ''
    beforeAll(async () => {
      id = (await createUser(newPerson())).id
    })
    itIsOnlyForAdmins(
      () => editAccount(null, formData({ id, fullName: 'اسم آخر', phoneNumber: '0599999999', idNumber: '' })),
      async () => expect((await reload(id)).fullName).toBe(NAME)
    )
  })
})

describe('the sessions after an edit', () => {
  const sessionOf = (userId: string) => db.session.findUnique({ where: { userId } })
  const startSession = async (userId: string) =>
    (await db.$transaction((tx) => createSession(tx, userId, null, true))).token
  const newNumbers = {
    phone: () => ({ phoneNumber: newPerson().phoneNumber }),
    ID: () => ({ idNumber: newPerson().idNumber }),
    'phone and ID': () => {
      const { phoneNumber, idNumber } = newPerson()
      return { phoneNumber, idNumber }
    },
  }
  const cases = Object.entries(newNumbers)

  it.each(cases)('end at once when the %s number of another user changes', async (_case, change) => {
    const { user, admin, submit } = await setUp({ role: 'TEACHER' })
    const token = await startSession(user.id)
    const bystander = await createUser(newPerson())
    const other = await startSession(bystander.id)
    expect(await validateSession(token)).toMatchObject({ id: user.id })

    expect(await submit(change())).toEqual(SAVED)
    expect(await validateSession(token)).toBeNull()
    expect(await sessionOf(user.id)).toBeNull()
    // Nobody else is logged out
    expect(await validateSession(other)).toMatchObject({ id: bystander.id })
    expect((await requireAuth()).user.id).toBe(admin.id)
  })

  it('also end for another admin', async () => {
    const { user, submit } = await setUp({ role: 'ADMIN' })
    const token = await startSession(user.id)
    expect(await submit(newNumbers.phone())).toEqual(SAVED)
    expect(await validateSession(token)).toBeNull()
  })

  it.each([
    ['only the name changes', () => ({ fullName: 'اسم جديد' })],
    ['nothing changes', () => ({})],
    ['the same numbers are typed again', ({ phoneNumber, idNumber }: Person) => ({ phoneNumber: arabicDigits(phoneNumber), idNumber })],
    ['the edit is refused', () => ({ phoneNumber: newPerson().phoneNumber, idNumber: '12' })],
  ])('stay when %s', async (_case, change) => {
    const { person, user, submit } = await setUp()
    const token = await startSession(user.id)
    const before = await sessionOf(user.id)
    await submit(change(person) as Record<string, string>)
    expect(await sessionOf(user.id)).toEqual(before)
    expect(await validateSession(token)).toMatchObject({ id: user.id })
  })

  it('stay when the change cannot be saved', async () => {
    const { user, submit } = await setUp()
    const token = await startSession(user.id)
    vi.mocked(recordAuditLog).mockRejectedValueOnce(new Error('failed'))
    expect(await submit(newNumbers.phone())).toEqual({ success: false, error: 'auth.busy' })
    expect(await validateSession(token)).toMatchObject({ id: user.id })
  })

  it.each(cases)('stay for an admin who changes the own %s number', async (_case, change) => {
    const { admin, submit } = await setUp()
    const token = (await readSessionCookie())!
    expect(await submit({ id: admin.id, phoneNumber: admin.phoneNumber, ...change() })).toEqual(SAVED)
    expect(await validateSession(token)).toMatchObject({ id: admin.id })
    expect((await requireAuth()).user.id).toBe(admin.id)
  })

  // A login with the old numbers at the same moment. Without the row lock, its session would stay.
  describe.each(cases)('next to a login, when the %s number changes', (_case, change) => {
    it('end when the login is first', async () => {
      const { person, user, admin } = await setUp()
      const { phoneNumber } = person
      let answer!: ReturnType<typeof login>
      let edit!: Promise<unknown>
      await db.$transaction(async (tx) => {
        // The login has locked the user, and waits here before it saves the session
        await tx.$executeRaw`LOCK TABLE sessions IN SHARE MODE`
        answer = login(person)
        await waitingForLocks(1)
        const changes = { id: user.id, fullName: NAME, phoneNumber, idNumber: '', ...change() }
        edit = changeAccount({ id: admin.id, ipAddress: null }, changes)
        await waitingForLocks(2)
      })
      expect(await answer).toBe('/student/dashboard')
      expect(await edit).toEqual(SAVED)
      expect(await sessionOf(user.id)).toBeNull()
    })

    it('do not start when the change is first', async () => {
      const { person, user, admin } = await setUp()
      const { phoneNumber } = person
      let answer!: ReturnType<typeof login>
      let edit!: Promise<unknown>
      await ownerDb.$transaction(async (tx) => {
        // The change has locked the user, and waits here before it is saved
        await tx.$executeRaw`LOCK TABLE audit_logs IN SHARE MODE`
        const changes = { id: user.id, fullName: NAME, phoneNumber, idNumber: '', ...change() }
        edit = changeAccount({ id: admin.id, ipAddress: null }, changes)
        await waitingForLocks(1)
        answer = login(person)
        await waitingForLocks(2)
      })
      expect(await edit).toEqual(SAVED)
      expect(await answer).toBeNull()
      expect(await sessionOf(user.id)).toBeNull()
      const attempts = await db.loginAttempt.findMany({ where: { phoneNumber } })
      expect(attempts).toMatchObject([{ successful: false }])
    })

    it('end when somebody else logs in as an admin who changes the own numbers', async () => {
      const { admin } = await setUp()
      const sessionToken = (await readSessionCookie())!
      // The other login replaces the session of the admin, after the request of the admin was accepted
      const stranger = await startSession(admin.id)
      const changes = { id: admin.id, fullName: NAME, phoneNumber: admin.phoneNumber, idNumber: '', ...change() }
      expect(await changeAccount({ id: admin.id, ipAddress: null, sessionToken }, changes)).toEqual(SAVED)
      expect(await validateSession(stranger)).toBeNull()
    })
  })

  // Someone uses the login of an admin, and sends one request after the other to keep it
  it('cannot change anything when they end while the request waits', async () => {
    const { admin } = await setUp()
    const user = await createUser(newPerson())
    const stolen = { id: admin.id, ipAddress: null, sessionToken: await startSession(admin.id) }
    const real = { id: (await createUser(newPerson(), { role: 'ADMIN' })).id, ipAddress: null }
    const { phoneNumber } = newPerson()
    const numbers = { fullName: NAME, idNumber: '' }
    let answers!: Promise<unknown>[]
    let edit!: Promise<unknown>
    await ownerDb.$transaction(async (tx) => {
      // The real admin has locked the rows, and waits here before the change is saved
      await tx.$executeRaw`LOCK TABLE audit_logs IN SHARE MODE`
      edit = changeAccount(real, { id: admin.id, ...numbers, phoneNumber })
      await waitingForLocks(1)
      answers = [
        changeAccount(stolen, { id: admin.id, ...numbers, phoneNumber: newPerson().phoneNumber }),
        accounts.createAccount(stolen, { ...newPerson(), fullName: 'حساب', role: 'TEACHER' }),
        accounts.deactivateAccount(stolen, user.id),
      ]
      await waitingForLocks(4)
    })
    expect(await edit).toEqual(SAVED)
    const expired = { success: false, error: 'auth.sessionExpired' }
    expect(await Promise.all(answers)).toEqual([expired, expired, expired])
    expect((await reload(admin.id)).phoneNumber).toBe(phoneNumber)
    expect((await reload(user.id)).deactivatedAt).toBeNull()
  })

  it('never belong to old numbers, whatever the order of logins and changes is', async () => {
    const admin = { id: (await createUser(newPerson(), { role: 'ADMIN' })).id, ipAddress: null }
    const people = Array.from({ length: 20 }, () => newPerson())
    const users = await Promise.all(people.map((person) => createUser(person)))
    await Promise.all(
      people.flatMap((person, i) => [
        login(person),
        new Promise((resolve) => setTimeout(resolve, i * 3)).then(() =>
          changeAccount(admin, { id: users[i].id, fullName: NAME, phoneNumber: person.phoneNumber, idNumber: newPerson().idNumber })
        ),
        login(person),
      ])
    )
    expect(await db.session.count({ where: { userId: { in: users.map(({ id }) => id) } } })).toBe(0)
    expect(output.filter((line) => /failed:/.test(String(line)) && /Login/.test(String(line)))).toEqual([])
  }, 15_000)
})

describe('the edit page', () => {
  const open = async (id: string) =>
    renderToStaticMarkup(await EditAccountPage({ params: Promise.resolve({ id }) }))

  it('shows the name, the phone and only the masked ID number', async () => {
    const { person, user } = await setUp()
    const html = await open(user.id)
    expect(html).toContain(`value="${NAME}"`)
    expect(html).toContain(`value="${person.phoneNumber}"`)
    expect(html).toContain(`<bdi dir="ltr">****${person.idNumber.slice(-4)}</bdi>`)
    expect(html).not.toContain('name="role"')
    expect(findSecrets(html, { idNumbers })).toEqual([])
  })

  it.each(['x', "' OR 1=1", '11111111-1111-4111-8111-111111111111'])('does not exist for the ID "%s"', async (id) => {
    await logInAs('ADMIN')
    await expect(open(id)).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })
  })

  describe('access', () => {
    let id = ''
    beforeAll(async () => {
      id = (await createUser(newPerson())).id
    })
    itIsOnlyForAdmins(() => open(id))
  })
})

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in the output and the audit log', async () => {
  await expectNoSecrets(output, { idNumbers })
  const entries = JSON.stringify(await db.auditLog.findMany({ where: { action: { startsWith: 'account_' } } }))
  expect(entries.replace(UUID, '')).not.toMatch(/05\d{8}/)
})
