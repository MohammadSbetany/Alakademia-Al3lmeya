import { clearCookies, redirectOf } from './setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { editAccount } from '@/app/actions/account-management'
import { loginUser } from '@/app/actions/auth'
import EditAccountPage from '@/app/admin/accounts/[id]/edit/page'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { itIsOnlyForAdmins, logIn, logInAs } from './setup/log-in'
import { captureOutput, expectNoSecrets, findSecrets } from './setup/no-secrets'
import { arabicDigits, comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

vi.mock('@/lib/audit', { spy: true })

const PASSWORD = 'a password for tests'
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
  return redirectOf(() => loginUser(null, formData({ phoneNumber, idNumber, password: PASSWORD })))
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
    expect(await reload(user.id)).toEqual({ ...user, fullName: 'نور الدين', updatedAt: expect.any(Date) })
    expect(await entriesOf(admin.id)).toEqual([
      {
        action: 'account_name_updated',
        details: { accountId: user.id, oldName: NAME, newName: 'نور الدين' },
        ipAddress: admin.ipAddress,
      },
    ])
  })

  it('saves a new phone and ID number, which then work for the login, and the old ones do not', async () => {
    const { person, user, admin, submit } = await setUp({ password: PASSWORD })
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

  it('ignores a role, a password and a status that were added by hand', async () => {
    const { user, submit } = await setUp()
    const added = { role: 'ADMIN', passwordHash: 'x', deactivatedAt: '2026-01-01', idNumberHmac: 'x' }
    expect(await submit({ fullName: 'اسم جديد', ...added })).toEqual(SAVED)
    expect(await reload(user.id)).toEqual({ ...user, fullName: 'اسم جديد', updatedAt: expect.any(Date) })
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
    ['phoneNumber', '12', 'account.phoneInvalid'],
    ['idNumber', '12345678', 'account.idNumberInvalid'],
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

  it('does not deadlock when two admins change the ID numbers of each other', async () => {
    const [a, b] = [await logInAs('ADMIN'), await logInAs('ADMIN')]
    const edit = async (adminId: string, id: string) => {
      const { phoneNumber, idNumber } = newPerson()
      const { editAccount: change } = await import('@/lib/accounts')
      return change({ id: adminId, ipAddress: null }, { id, fullName: NAME, phoneNumber, idNumber })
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

describe('the edit page', () => {
  const open = async (id: string) =>
    renderToStaticMarkup(await EditAccountPage({ params: Promise.resolve({ id }) }))

  it('shows the name, the phone and only the masked ID number', async () => {
    const { person, user } = await setUp({ password: PASSWORD })
    const html = await open(user.id)
    expect(html).toContain(`value="${NAME}"`)
    expect(html).toContain(`value="${person.phoneNumber}"`)
    expect(html).toContain(`<bdi dir="ltr">****${person.idNumber.slice(-4)}</bdi>`)
    expect(html).not.toContain('name="role"')
    expect(findSecrets(html, { idNumbers, passwords: [PASSWORD] })).toEqual([])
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
  await expectNoSecrets(output, { idNumbers, passwords: [PASSWORD] })
  const entries = JSON.stringify(await db.auditLog.findMany({ where: { action: { startsWith: 'account_' } } }))
  expect(entries).not.toMatch(/05\d{8}/)
})
