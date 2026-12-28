import { clearCookies } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ReadyExamPage, { metadata } from '@/app/admin/ready-results/[examId]/page'
import ReadyResultsPage from '@/app/admin/ready-results/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { getReadyExam } from '@/lib/ready-results'
import { klass, member, user, type TestClass } from '../academics/world'
import { enter, gradeExam, gradeSchool, newMakeup, NOW, sit, type School } from '../grades/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { rename } from './helpers/read'

// Next.js has a router only in its own pages
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({}) }))

const texts = messages.readyResults
type Query = Record<string, string | string[] | undefined>
const list = async (query: Query = {}) => renderToStaticMarkup(await ReadyResultsPage({ searchParams: Promise.resolve(query) }))
const count = (html: string, part: string) => html.split(part).length - 1
const asAdmin = async (query?: Query) => {
  await logInAs('ADMIN')
  return list(query)
}

// The exams of the school are over at this moment
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }) })
afterAll(() => { vi.useRealTimers() })
beforeEach(clearCookies)

describe('the list without a ready exam', () => {
  itIsOnlyForAdmins(() => list())

  it('says that nothing is ready, without filters', async () => {
    const html = await asAdmin()
    expect(html).toContain(`>${texts.none}<`)
    expect(html).not.toContain('<select')
  })
})

describe('the list of the ready results', () => {
  let s: School
  let second: TestClass
  beforeAll(async () => {
    s = await gradeSchool(2, ['a@1'])
    second = await klass(s.yearId, 1, [`${s.tag}a@1`], { [`${s.tag}a@1`]: s.c.o['a@1'] })
    const { midterm } = s.exams['a@1']
    await sit(s.students[0].id, midterm, 20)
    await sit(s.students[1].id, midterm, 10)
    await rename(s.students[0].id, 'سارة خليل')
    const other = await user('STUDENT')
    await member(other, second, [s.c.o['a@1']], '2026-09-01')
    await sit(other, midterm, 10)
  })

  it('shows each exam once, with one message for each class (1.2, 3.4, 3.5)', async () => {
    const html = await asAdmin()
    expect(count(html, '<article')).toBe(2)
    expect(count(html, texts.openAnswers + '</a>')).toBe(2)
    // Two classes in two exams. Only one of the four has a name
    expect(count(html, `<span class="font-bold">${s.c.name}</span>`)).toBe(2)
    expect(count(html, `<span class="font-bold">${second.name}</span>`)).toBe(2)
    expect(count(html, texts.noFullMarks)).toBe(3)
    expect([count(html, `>${texts.share}<`), count(html, `>${texts.copy}<`)]).toEqual([1, 1])
    expect(html).toContain('\u200F1. سارة خليل')
    expect(html).toContain('2026-2027')
    expect(findSecrets(html)).toEqual([])
  })

  it('loads no file (4.11)', async () => {
    const html = await asAdmin()
    expect(html).toContain(`href="/admin/ready-results/${s.exams['a@1'].midterm}"`)
    expect(html).not.toContain('/api/')
    expect(html).not.toContain(texts.answersLoading)
  })

  it('shows only the message of the chosen class, already open (1.4)', async () => {
    const own = await asAdmin({ class: s.c.id.toUpperCase(), exam: 'MIDTERM' })
    expect([count(own, '<article'), count(own, '<details open=""')]).toEqual([1, 1])
    expect(own).not.toContain(`<span class="font-bold">${second.name}</span>`)
    expect(own).toContain(`href="/admin/ready-results/${s.exams['a@1'].midterm}?class=${s.c.id}"`)
    expect(own).toContain(`<option value="${s.c.id}" selected="">`)

    const other = await asAdmin({ class: second.id })
    expect(other).toContain(texts.noFullMarks)
    for (const part of ['سارة خليل', texts.openFull, `>${texts.share}<`, `>${texts.copy}<`]) expect(other).not.toContain(part)
  })

  it('says when only the filter finds nothing, and keeps the filters (1.5)', async () => {
    const html = await asAdmin({ subject: s.c.id })
    expect(html).toContain(`>${texts.noneFound}<`)
    expect(html).toContain(`<option value="${s.c.id}"`)
    // A wrong value is no filter
    for (const query of [{ class: 'x' }, { exam: 'DEMO' }, { class: [s.c.id, 'x'] }, { page: '-1' }]) {
      expect(count(await asAdmin(query), '<article')).toBe(2)
    }
  })

  it('shows the notes beside what they are about (1.8, 5.4, 5.5)', async () => {
    const { midterm, final } = s.exams['a@1']
    const quiet = await asAdmin()
    for (const note of ['تغيّرت علامات', 'صُحّح الامتحان', 'لدى بعض الطلاب']) expect(quiet).not.toContain(note)
    await newMakeup(s, s.students[1].id, midterm, '2027-06-20T08:00:00Z', '2027-06-20T10:00:00Z')
    await db.exam.update({ where: { id: midterm }, data: { releasedAt: new Date('2026-11-12T00:00:00Z') } })
    await db.exam.update({ where: { id: final }, data: { correctedAt: new Date('2027-06-15T09:05:00Z') } })
    await enter(s, s.students[1].e['a@1'], final, '40')
    const view = await getReadyExam(final, undefined)
    if (typeof view === 'string') throw new Error(view)
    expect(view.classes.find((c) => c.id === s.c.id)!.changedAt).toEqual(NOW)

    const html = await asAdmin()
    expect(html).toContain('إذا شاركتها الآن. عددهم: 1')
    expect(html).toContain('آخر تصحيح: 15\u00A0حزيران 2027 في 12:05\u00A0م')
    expect(html).toContain('آخر تغيير: 20\u00A0حزيران 2027 في 12:00\u00A0م')
  })

  it('shows 20 exams on a page, and keeps the filter on the next one (1.1)', async () => {
    const many = await gradeSchool(0, Array.from({ length: 11 }, (_, i) => `p${i}@1`))
    const first = await asAdmin({ class: many.c.id })
    expect(count(first, '<article')).toBe(20)
    const next = `/admin/ready-results?class=${many.c.id}&amp;page=2`
    expect(first).toContain(`href="${next}"`)
    const last = await asAdmin({ class: many.c.id, page: '2' })
    expect(count(last, '<article')).toBe(2)
    // A page that does not exist is the last one
    expect(count(await asAdmin({ class: many.c.id, page: '99' }), '<article')).toBe(2)
  })
})

describe('the page of one exam', () => {
  let s: School
  beforeAll(async () => {
    s = await gradeSchool(1)
    await sit(s.students[0].id, s.exams['a@1'].midterm, 20)
    await rename(s.students[0].id, 'هدى سالم')
  })
  const page = async (examId: string, query: Query = {}) =>
    renderToStaticMarkup(await ReadyExamPage({ params: Promise.resolve({ examId }), searchParams: Promise.resolve(query) }))

  itIsOnlyForAdmins(() => page(s.exams['a@1'].midterm))

  it('has the message above the file, and no answer in the page itself (4.11, 4.15)', async () => {
    await logInAs('ADMIN')
    const { midterm } = s.exams['a@1']
    const html = await page(midterm)
    expect(html).toContain('<h1')
    expect(html.indexOf('هدى سالم')).toBeGreaterThan(0)
    expect(html.indexOf('هدى سالم')).toBeLessThan(html.indexOf(texts.answersLoading))
    expect(html).not.toMatch(/أول سؤال|الإجابة الصحيحة/)
    expect(await page(midterm.toUpperCase(), { class: s.c.id.toUpperCase() })).toContain('هدى سالم')
  })

  it('says that an exam is not ready, without its name (1.7, 6.5)', async () => {
    await logInAs('ADMIN')
    const { final } = s.exams['a@1']
    const { subject } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o['a@1'] }, select: { subject: true } })
    expect(await page(final)).toContain(subject.name)
    await db.exam.update({ where: { id: final }, data: { cancelledAt: NOW } })
    const html = await page(final)
    expect(html).toContain('نتائج هذا الامتحان غير جاهزة')
    for (const part of [subject.name, s.c.name, messages.exams.type.FINAL, '<article']) expect(html).not.toContain(part)
    expect(metadata.title).toBe('رسائل العلامة الكاملة')
  })

  it('does not exist for a wrong ID, another kind of exam, or a class of another exam (6.5)', async () => {
    await logInAs('ADMIN')
    const { midterm } = s.exams['a@1']
    const other = await gradeSchool(0)
    const demo = await gradeExam({ admin: s.admin, offeringId: s.c.o['a@1'] }, 'DEMO', '0', '2026-11-10')
    const cases: [string, Query][] = [
      ['x', {}], [randomUUID(), {}], [demo, {}], [midterm, { class: other.c.id }], [midterm, { class: 'x' }], [midterm, { class: [s.c.id, s.c.id] }],
    ]
    for (const [id, query] of cases) {
      const error = await page(id, query).catch((thrown: { digest?: string }) => thrown.digest)
      expect(error).toBe('NEXT_HTTP_ERROR_FALLBACK;404')
    }
  })
})
