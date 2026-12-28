import { clearCookies } from '../setup/next-mocks'
import { randomInt, randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ContinuedWarningsPage from '@/app/admin/continued-warnings/page'
import type { Prisma } from '@/generated/prisma/client'
import { addStudents, updateClass } from '@/lib/academics'
import { createAccount } from '@/lib/accounts'
import { getContinuedWarnings } from '@/lib/continued-warnings'
import { db } from '@/lib/db'
import * as queries from '@/lib/db/queries/continued-warnings'
import { formatDateTime, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logIn } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { at, fingerprints, insist, klass, member, saved, user, year } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({}),
  usePathname: () => '/',
}))
vi.mock('@/lib/db/queries/continued-warnings', { spy: true })

const t = messages.continuedWarnings
const W9 = { code: 'W9', params: {} }
const W28 = { code: 'W28', params: {} }
const IP = '203.0.113.77'

let admin: string
let name: string
beforeAll(async () => {
  admin = await user('ADMIN', 'مدير أول')
  name = (await db.user.findUniqueOrThrow({ where: { id: admin } })).fullName
})
beforeEach(clearCookies)

const entry = (createdAt: string, details: Prisma.InputJsonObject, data: Partial<Prisma.AuditLogCreateManyInput> = {}) =>
  db.auditLog.create({
    data: { userId: admin, action: 'exam_updated', details, ipAddress: IP, createdAt: new Date(createdAt), ...data },
  })
const page = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await ContinuedWarningsPage({ searchParams: Promise.resolve(query) }))

describe('the page', () => {
  itIsOnlyForAdmins(
    () => ContinuedWarningsPage({ searchParams: Promise.resolve({}) }),
    async () => expect(queries.continuedPage).not.toHaveBeenCalled()
  )
})

describe('what it shows of real actions', () => {
  it('one confirmation about several students once, with the class', async () => {
    const thisYear = await year(2040)
    const from = await klass(thisYear, 1, ['أ@1'])
    const to = await klass(thisYear, 1, ['ب@1'])
    const students = [await user('STUDENT', 'طالب سري'), await user('STUDENT'), await user('STUDENT')]
    await member(students[0], from, from.all, '2040-09-01')
    await member(students[1], from, from.all, '2040-09-01')
    await saved(insist((confirmed) => addStudents(at(admin, '2040-10-01'), { classId: to.id, studentIds: students, startedOn: '2040-10-01', offeringIds: to.all, confirmed })))

    const { items } = await getContinuedWarnings({ code: 'W10' })
    expect(items).toMatchObject([{
      name, action: t.action.class_student_transferred, students: 2, unreadable: false,
      warnings: [{ code: 'W10', params: { class: from.name } }],
      link: { href: `/admin/classes/${to.id}`, text: t.open.class },
    }])
    await logIn(admin)
    const html = await page({ code: 'W10' })
    expect(html).toContain(`سيُنقل منه، وستظهر له عبارة`)
    expect(html).toContain(`${t.students.replace('{count}', '2')}`)
    for (const hidden of ['طالب سري', ...students]) expect(html).not.toContain(hidden)
  })

  it('the warnings of the students of a class that moves to another year', async () => {
    const [thisYear, nextYear] = [await year(2042), await year(2043)]
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1'])
    const there = await klass(nextYear, 1, ['أ@1', 'ج@1'])
    const student = await user('STUDENT')
    await member(student, c, c.all, '2042-09-01')
    await member(student, there, there.all, '2042-09-01', { kind: 'SUBJECT_ONLY', studyYear: 1 })
    await saved(insist((confirmed) =>
      updateClass(at(admin, '2042-10-01'), { id: c.id, name: c.name, academicYearId: nextYear, studyYear: 1, confirmed })))
    const { items } = await getContinuedWarnings({ code: 'W8' })
    expect(items).toHaveLength(1)
    expect(items[0].warnings.map(({ code }) => code)).toEqual(['W6', 'W1', 'W8'])
    expect(items[0].link).toEqual({ href: `/admin/classes/${c.id}`, text: t.open.class })
  })
})

it('shows a phone or ID number of another form that admin confirmed, with a link to the account and without the number', async () => {
  await logIn(admin)
  const phoneNumber = `+9627${String(randomInt(1e8)).padStart(8, '0')}`
  const idNumber = `P${randomInt(1e6)}X`
  const name = 'صاحب رقم أجنبي'
  const create = (confirmed?: string[]) =>
    createAccount({ id: admin, ipAddress: IP }, { fullName: name, phoneNumber, idNumber, role: 'STUDENT' }, confirmed)
  const first = await create()
  expect(await create('warnings' in first ? fingerprints(first) : [])).toMatchObject({ success: true })
  const { id } = await db.user.findFirstOrThrow({ where: { phoneNumber } })
  const { items: [item] } = await getContinuedWarnings({ code: 'W57' })
  expect(item).toMatchObject({
    action: t.action.account_created, warnings: [{ code: 'W57' }, { code: 'W58' }], unreadable: false,
    link: { href: `/admin/accounts/${id}/edit`, text: t.open.account },
  })
  const html = await page({ code: 'W58' })
  for (const hidden of [name, phoneNumber, phoneNumber.slice(4), idNumber]) expect(html).not.toContain(hidden)
})

it('shows who created another admin, with the name of the new one and without the numbers', async () => {
  await logIn(admin)
  const phoneNumber = `05${String(randomInt(1e8)).padStart(8, '0')}`
  const idNumber = String(randomInt(1e9)).padStart(9, '0')
  const newAdmin = 'مدير جديد للقائمة'
  const create = (confirmed?: string[]) =>
    createAccount({ id: admin, ipAddress: IP }, { fullName: newAdmin, phoneNumber, idNumber, role: 'ADMIN' }, confirmed)
  const first = await create()
  expect(await create('warnings' in first ? fingerprints(first) : [])).toMatchObject({ success: true })
  const { id } = await db.user.findFirstOrThrow({ where: { phoneNumber } })
  const { items: [item] } = await getContinuedWarnings({ code: 'W59' })
  expect(item).toMatchObject({
    name, action: t.action.admin_created, warnings: [{ code: 'W59', params: { name: newAdmin } }], unreadable: false,
    link: { href: `/admin/accounts/${id}/edit`, text: t.open.account },
  })
  const html = await page({ code: 'W59' })
  expect(html).toContain(newAdmin)
  for (const hidden of [phoneNumber, idNumber]) expect(html).not.toContain(hidden)
})

describe('what it never shows', () => {
  it('another entry of the log, or another field of an entry', async () => {
    const teacher = await user('TEACHER', 'معلم سري')
    const when = '2031-03-01T08:00:00Z'
    await entry(when, { examId: randomUUID(), warnings: [] })
    await entry(when, { reason: 'x' }, { action: 'login_failed' })
    await entry(when, { warnings: [W9], automatic: true })
    await entry(when, { warnings: [W9] }, { userId: null })
    await entry(when, { warnings: [W9] }, { userId: teacher })
    const examId = randomUUID()
    const secret = { reason: 'سبب سري', old: 'قديم سري', new: 'جديد سري', phoneNumber: '0591234567', attemptId: randomUUID() }
    await entry(when, { examId, ...secret, warnings: [{ ...W28, params: { note: 'ملاحظة سرية' }, studentId: randomUUID() }] })

    const days = { from: '2031-03-01', to: '2031-03-01' }
    const { items } = await getContinuedWarnings(days)
    expect(items).toEqual([{
      at: new Date(when), name, action: t.action.exam_updated, warnings: [W28], unreadable: false, students: 0,
      link: { href: `/admin/exams/${examId}`, text: t.open.exam },
    }])
    await logIn(admin)
    const html = await page(days)
    expect(html).toContain(messages.warning.W28)
    expect(html).toContain(formatDateTime(new Date(when)))
    for (const hidden of ['سري', IP, secret.phoneNumber, secret.attemptId, 'login_failed']) expect(html).not.toContain(hidden)
  })

  it('shows the rest when a warning or an action is not known any more, and no link that is not an ID', async () => {
    const when = '2031-04-01T08:00:00Z'
    await entry(when, { examId: '../../login', warnings: [{ code: 'W999', params: {} }, W9] }, { action: 'constructor' })
    const days = { from: '2031-04-01', to: '2031-04-01' }
    expect((await getContinuedWarnings(days)).items).toMatchObject([{ action: t.otherAction, warnings: [W9], unreadable: true, link: null }])
    await logIn(admin)
    expect(await page(days)).toContain(t.unreadable)
  })
})

it('shows no number of a person on any page: no phone number, ID number, its last digits or its HMAC', async () => {
  await logIn(admin)
  const people = await db.user.findMany({ select: { phoneNumber: true, idNumberLast4: true, idNumberHmac: true } })
  const { pages } = await getContinuedWarnings({})
  for (let number = 1; number <= pages; number++) {
    const html = await page({ page: String(number) })
    expect(findSecrets(html)).toEqual([])
    expect(people.filter(({ phoneNumber, idNumberHmac }) => html.includes(phoneNumber) || html.includes(idNumberHmac))).toEqual([])
    expect(html).not.toMatch(/\*{4}|(?<!\d)05\d{8}(?!\d)|\+97[02]/)
  }
})

describe('the filter and the pages', () => {
  it('takes whole days of Hebron, both included', async () => {
    // Summer time: midnight in Hebron is 21:00 UTC
    for (const when of ['2032-07-09T20:59:59Z', '2032-07-09T21:00:00Z', '2032-07-10T20:59:59Z', '2032-07-10T21:00:00Z']) {
      await entry(when, { warnings: [W9] })
    }
    const times = async (from: string, to: string) =>
      (await getContinuedWarnings({ from, to })).items.map(({ at }) => at.toISOString().slice(0, 19))
    expect(await times('2032-07-10', '2032-07-10')).toEqual(['2032-07-10T20:59:59', '2032-07-09T21:00:00'])
    expect(await times('2032-07-11', '2032-07-12')).toEqual(['2032-07-10T21:00:00'])
    expect(await times('2032-07-12', '2032-07-10')).toEqual([])
  })

  it('has 25 on a page, the newest first, and keeps the filter in the links', async () => {
    const start = Date.parse('2033-01-10T08:00:00Z')
    for (let i = 0; i < 27; i++) await entry(new Date(start + i * 1000).toISOString(), { warnings: [i === 0 ? W28 : W9] })
    const days = { from: '2033-01-10', to: '2033-01-10' }
    const first = await getContinuedWarnings(days)
    expect([first.items.length, first.page, first.pages]).toEqual([25, 1, 2])
    expect(first.items[0].at.getTime()).toBe(start + 26_000)
    expect((await getContinuedWarnings({ ...days, page: '2' })).items.map(({ at }) => at.getTime())).toEqual([start + 1000, start])
    expect((await getContinuedWarnings({ ...days, page: '9' })).page).toBe(2)
    expect((await getContinuedWarnings({ ...days, code: 'W28' })).items).toHaveLength(1)
    await logIn(admin)
    expect(await page(days)).toContain('from=2033-01-10&amp;to=2033-01-10&amp;code=&amp;page=2')
  })

  it('takes wrong values as not given', async () => {
    const wrong = { from: 'x', to: '2030-02-31', code: "W1' OR 1=1", page: '-1', action: 'login_failed' }
    expect((await getContinuedWarnings(wrong)).filter).toEqual({ from: '', to: '', code: '' })
    expect((await getContinuedWarnings({ from: ['2033-01-10', '2033-01-11'], code: ['W9'] })).filter).toEqual({ from: '', to: '', code: '' })
  })
})
