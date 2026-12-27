import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ReadyResultsPage from '@/app/admin/ready-results/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { getReadyExam } from '@/lib/ready-results'
import { klass, member, user, type TestClass } from '../academics/world'
import { enter, gradeSchool, newMakeup, NOW, sit, type School } from '../grades/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { rename } from './helpers/read'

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
    expect(html).toContain('آخر تصحيح: 15 حزيران 2027، 12:05 م')
    expect(html).toContain('آخر تغيير: 20 حزيران 2027، 12:00 م')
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
