import { clearCookies, redirectOf, setCookieHeader } from './setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { searchAccounts } from '@/app/actions/account-management'
import AccountsPage from '@/app/admin/accounts/page'
import { listAccounts, readAccountSearch } from '@/lib/accounts'
import { db } from '@/lib/db'
import { accountsMatching, PERSON } from '@/lib/db/queries/users'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logIn, logInAs } from './setup/log-in'
import { findSecrets } from './setup/no-secrets'
import { ownerDb } from './setup/owner-db'
import { arabicDigits, createUser, formData, idNumbers, newPerson, removeUsers } from './setup/people'

const START = Date.UTC(2026, 0, 1)
let made = 0

async function add(fullName: string, options: Parameters<typeof createUser>[1] = {}, phoneNumber?: string) {
  const person = newPerson(phoneNumber ? { phoneNumber } : {})
  const { id } = await createUser(person, options)
  made += 1
  await db.user.update({ where: { id }, data: { fullName, createdAt: new Date(START + made * 1000) } })
  return id
}

const names = async (...args: Parameters<typeof listAccounts>) =>
  (await listAccounts(...args)).accounts.map(({ fullName }) => fullName)
const find = (search: string) => names({ search }, 1)
const open = async (query: Record<string, string | string[]> = {}) =>
  renderToStaticMarkup(await AccountsPage({ searchParams: Promise.resolve(query) }))

let adminId: string

beforeAll(async () => {
  await add('طالب قديم')
  adminId = await add('المدير الأول', { role: 'ADMIN' })
  await add('خالد Khaled 100%', { role: 'TEACHER' }, '0591112222')
  await add('سارة_أحمد', { role: 'TEACHER', deactivated: true }, '0593334444')
  await add('المدير الثاني', { role: 'ADMIN', deactivated: true })
  for (let i = 1; i <= 40; i++) await add(`طالب رقم ${i}`)
  await add('عبد الله محمد', {}, '0598887777')
})

beforeEach(clearCookies)

describe('the list', () => {
  it('shows admins, then teachers, then students, each group with the newest first', async () => {
    expect((await names({}, 1)).slice(0, 7)).toEqual([
      'المدير الثاني',
      'المدير الأول',
      'سارة_أحمد',
      'خالد Khaled 100%',
      'عبد الله محمد',
      'طالب رقم 40',
      'طالب رقم 39',
    ])
  })

  it('has 20 accounts per page, each account on one page', async () => {
    const pages = [await listAccounts({}, 1), await listAccounts({}, 2), await listAccounts({}, 3)]
    expect(pages.map(({ accounts }) => accounts.length)).toEqual([20, 20, 6])
    expect(pages[0]).toMatchObject({ total: 46, page: 1, pages: 3 })
    expect(new Set(pages.flatMap(({ accounts }) => accounts.map(({ id }) => id))).size).toBe(46)
  })

  it('keeps a complete order when accounts are created at the same moment', async () => {
    const createdAt = new Date(START - 1000)
    const people = Array.from({ length: 45 }, () => newPerson({ phoneNumber: '0560000000' }))
    const ids = await Promise.all(people.map(async (person) => (await createUser(person)).id))
    await db.user.updateMany({ where: { id: { in: ids } }, data: { createdAt } })
    const seen = []
    for (const page of [1, 2, 3]) seen.push(...(await listAccounts({ search: '0560000000' }, page)).accounts)
    expect(new Set(seen.map(({ id }) => id)).size).toBe(45)
    await removeUsers(ownerDb, ids)
  })

  it('shows the last page for a page after the end, and an empty first page without results', async () => {
    expect(await listAccounts({}, 999_999_999)).toMatchObject({ page: 3, pages: 3 })
    expect(await listAccounts({ search: 'لا أحد' }, 5)).toEqual({ accounts: [], total: 0, page: 1, pages: 1 })
  })

  it('returns exactly the fields that the page shows', async () => {
    const [account] = (await listAccounts({ search: '0591112222' }, 1)).accounts
    expect(account).toEqual({
      id: expect.any(String),
      fullName: 'خالد Khaled 100%',
      maskedIdNumber: expect.stringMatching(/^\*{4}\d{4}$/),
      phoneNumber: '0591112222',
      role: 'TEACHER',
      active: true,
    })
    expect(findSecrets(await listAccounts({}, 1), { idNumbers })).toEqual([])
  })

  it('lets the student picker use the same search without getting the phone number', async () => {
    const found = await db.user.findMany({ where: accountsMatching({ search: '8887777', role: 'STUDENT' }), select: PERSON })
    expect(found).toHaveLength(1)
    expect(Object.keys(found[0]).sort()).toEqual(['deactivatedAt', 'fullName', 'id', 'idNumberLast4', 'role'])
  })
})

describe('the search', () => {
  it.each([
    ['part of a name', 'الله مح', 'عبد الله محمد'],
    ['a name with other spaces and hidden signs', '  \u200fعبد \u00a0 الله\t', 'عبد الله محمد'],
    ['Latin letters in the other case', 'kHALED', 'خالد Khaled 100%'],
    ['part of a phone number', '88877', 'عبد الله محمد'],
    ['Arabic digits', arabicDigits('0598887'), 'عبد الله محمد'],
    ['Persian digits', '۰۵۹۸۸۸۷', 'عبد الله محمد'],
    ['spaces and dashes', '0598-887 777', 'عبد الله محمد'],
    ['a whole number with a country code', '+970 598 887 777', 'عبد الله محمد'],
    ['a whole number with 972', '972598887777', 'عبد الله محمد'],
    ['the start of a number with a country code', '+97059888', 'عبد الله محمد'],
    ['a percent sign', '100%', 'خالد Khaled 100%'],
    ['an underscore', 'رة_', 'سارة_أحمد'],
  ])('finds %s', async (_case, search, name) => {
    expect(await find(search)).toEqual([name])
  })

  it('finds a phone number of another country, whole or a part of it', async () => {
    await add('زيد عمان', {}, '+962797778888')
    for (const search of ['+962797778888', '+962 79 777', '٧٩٧٧٧٨٨', '+962-797-778-888']) {
      expect(await find(search), search).toEqual(['زيد عمان'])
    }
  })

  it.each(['%', '_', '\\', "' OR 1=1 --", '%%', 'رقم_1', '-', '+'])('reads %s as plain text', async (search) => {
    const found = await find(search)
    expect(found.every((name) => name.includes(search))).toBe(true)
  })

  it('does not fail with a null character or a very long text', async () => {
    expect(await find('عبد\0الله')).toEqual(['عبد الله محمد'])
    expect(await find('x'.repeat(50_000))).toEqual([])
  })

  describe('with other forms of the letters', () => {
    const NAMES = ['أحمد مُصطفى إبراهيم', 'احمد مصطفي ابراهيم', 'آية رائد', 'فاطمه مومن']
    let ids: string[]
    beforeAll(async () => {
      ids = []
      for (const name of NAMES) ids.push(await add(name))
    })
    afterAll(() => removeUsers(ownerDb, ids))

    it.each<[string, string, number[]]>([
      ['no hamza', 'احمد مصطفى', [1, 0]],
      ['hamza', 'أحمد مصطفى', [1, 0]],
      ['hamza, ى as ي, tashkeel and tatweel', 'مُصـطفي إبراهيم', [1, 0]],
      ['no madda, and ئ as ي', 'ايه رايد', [2]],
      ['ة and ؤ', 'فاطمة مؤمن', [3]],
    ])('finds the same with %s', async (_case, search, places) => {
      expect(await find(search)).toEqual(places.map((place) => NAMES[place]))
    })

    it('still needs the words in their order, and finds nobody with only tatweel', async () => {
      expect(await find('مصطفى احمد')).toEqual([])
      expect(await find('ـ')).toEqual([])
    })
  })

  it('does not search in the ID number', async () => {
    const id = await add('صاحب الرقم')
    const { idNumberLast4, idNumberHmac } = await db.user.findUniqueOrThrow({ where: { id } })
    for (const search of [`****${idNumberLast4}`, idNumberHmac]) expect(await find(search)).toEqual([])
    await removeUsers(ownerDb, [id])
  })
})

describe('the filters', () => {
  it('work alone and together', async () => {
    expect(await names({ role: 'TEACHER' }, 1)).toEqual(['سارة_أحمد', 'خالد Khaled 100%'])
    expect(await names({ active: false }, 1)).toEqual(['المدير الثاني', 'سارة_أحمد'])
    expect(await names({ active: true, role: 'ADMIN' }, 1)).toEqual(['المدير الأول'])
    expect(await names({ active: false, role: 'TEACHER', search: 'خالد' }, 1)).toEqual([])
    expect(await names({ active: true, role: 'TEACHER', search: '059' }, 1)).toEqual(['خالد Khaled 100%'])
  })
})

describe('the page', () => {
  it('shows and marks the accounts, without secrets', async () => {
    await logIn(adminId)
    const html = await open({ role: 'TEACHER' })
    expect(html).toContain('0593334444')
    expect(html).toContain('سارة_أحمد')
    // Each account once in the cards and once in the table: CSS shows one of them (19.9)
    const parts = [html.slice(0, html.indexOf('<table')), html.slice(html.indexOf('<table'))]
    for (const part of parts) {
      expect(part.match(new RegExp(`>${messages.accounts.inactive}</span>`, 'g'))).toHaveLength(1)
      expect(part.match(new RegExp(`>${messages.accounts.active}</span>`, 'g'))).toHaveLength(1)
    }
    expect(html).toMatch(/<bdi dir="ltr">\*{4}\d{4}<\/bdi>/)
    expect(html).not.toContain('المدير الثاني')
    expect(findSecrets(html, { idNumbers })).toEqual([])
  })

  it('keeps the filters in the links to the other pages, but never the search text', async () => {
    await logIn(adminId)
    await redirectOf(() => searchAccounts(formData({ search: 'طالب', role: 'STUDENT', status: 'active' })))
    const html = await open({ role: 'STUDENT', status: 'active', page: '2' })
    expect(html).toContain('href="/admin/accounts?role=STUDENT&amp;status=active&amp;page=3"')
    expect(html).toContain('href="/admin/accounts?role=STUDENT&amp;status=active"')
    expect(html).toContain('value="طالب"')
    const links = [...html.matchAll(/href="([^"]*)"/g)].map(([, link]) => decodeURIComponent(link))
    expect(links.length).toBeGreaterThan(20)
    expect(links.filter((link) => /search|طالب/.test(link))).toEqual([])
  })

  const wrongQueries: Record<string, string | string[]>[] = [
    { page: '0' },
    { page: '-1' },
    { page: '1e9' },
    { page: '9'.repeat(30) },
    { page: ['1', '2'] },
    { role: 'x' },
    { status: ['active'] },
  ]
  it.each(wrongQueries)('opens with the wrong query %j', async (query) => {
    await logIn(adminId)
    expect(await open(query)).toContain('المدير الثاني')
  })

  describe('access', () => itIsOnlyForAdmins(() => open()))
})

describe('the search form', () => {
  const submit = (fields: Record<string, string>) => redirectOf(() => searchAccounts(formData(fields)))

  it('saves the text in a cookie of this page, and puts only the filters in the URL', async () => {
    await logInAs('ADMIN')
    const path = await submit({ search: ' 0598887777 ', role: 'STUDENT', status: '', page: '7' })
    expect(path).toBe('/admin/accounts?role=STUDENT')
    const cookie = setCookieHeader()!.match(/account-search=.*/)?.[0]
    expect(cookie).toMatch(/Path=\/admin\/accounts;.*HttpOnly; SameSite=strict/i)
    expect(await readAccountSearch()).toBe('0598887777')
    expect(await open()).toContain('عبد الله محمد')
  })

  it('ends the search with an empty text, and everything with the button for all accounts', async () => {
    await logInAs('ADMIN')
    await submit({ search: 'خالد' })
    expect(await submit({ search: '', role: 'TEACHER' })).toBe('/admin/accounts?role=TEACHER')
    expect(await readAccountSearch()).toBe('')

    await submit({ search: 'خالد' })
    expect(await submit({ search: 'خالد', role: 'TEACHER', status: 'active', all: '1' })).toBe('/admin/accounts')
    expect(await readAccountSearch()).toBe('')
  })

  it('accepts a request that was changed by hand', async () => {
    await logInAs('ADMIN')
    const form = formData({ role: '../x', status: 'x' })
    form.set('search', new File(['x'], 'x.txt'))
    expect(await redirectOf(() => searchAccounts(form))).toBe('/admin/accounts')
    await submit({ search: 'x'.repeat(5000) })
    expect(await readAccountSearch()).toBe('x'.repeat(100))
  })

  describe('access', () => itIsOnlyForAdmins(() => searchAccounts(formData({ search: 'خالد' }))))
})
