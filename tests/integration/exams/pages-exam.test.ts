import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminExamPage from '@/app/admin/exams/[id]/page'
import TeacherExamPage from '@/app/teacher/exams/[id]/page'
import { db } from '@/lib/db'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { newExam, newRequest, publish, published, school, starts, T, nobodyStarts, type School } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const texts = messages.exams
const labels = messages.examsNew
const props = (id: string) => ({ params: Promise.resolve({ id }) })
const asAdmin = async (id: string) => renderToStaticMarkup(await AdminExamPage(props(id)))
const asTeacher = async (id: string) => renderToStaticMarkup(await TeacherExamPage(props(id)))
const has = (html: string, button: string) => new RegExp(`<button[^>]*>${button}</button>`).test(html)
const notFound = { digest: expect.stringContaining('404') }
/** The exam of November 10, but far in the future, so it is not released */
const LATER = { startsAt: new Date('2090-11-10T09:00:00Z'), endsAt: new Date('2090-11-10T12:00:00Z') }

let s: School
let other: School

beforeAll(async () => {
  s = await school(1)
  other = await school(0)
  await published(s, 2)
  await publish(s.midterm, LATER)
})

beforeEach(async () => {
  clearCookies()
  await nobodyStarts()
})

describe('the exam page of admin', () => {
  beforeEach(async () => {
    await logInAs('ADMIN')
  })
  itIsOnlyForAdmins(() => asAdmin(s.midterm))

  it('shows the date and the time as two fields, in Hebron time (9.1)', async () => {
    const html = await asAdmin(s.midterm)
    for (const value of ['2090-11-10', '11:00', '14:00', '60']) expect(html).toContain(`value="${value}"`)
    expect(html).toContain(texts.state.PUBLISHED)
    const releaseAt = new Date(LATER.endsAt.getTime() + 24 * 3_600_000)
    expect(html).toContain(fillText(texts.releaseAt, { date: formatDate(releaseAt), time: formatTime(releaseAt) }))
    expect(has(html, texts.action.unpublish)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(true)
    expect(has(html, texts.action.publish)).toBe(false)
    expect(has(html, texts.action.undo)).toBe(false)
    expect(findSecrets(html)).toEqual([])
  })

  it('says that the results wait for requests (12.4)', async () => {
    const id = await newExam(s.offeringId, { type: 'ADDITIONAL', percentage: 10 })
    await publish(id, LATER)
    await newRequest(s, s.students[0], id)
    expect(await asAdmin(id)).toContain(fillText(texts.releaseWaits, { count: 1 }))
  })

  it('shows a cancelled exam without forms, and offers to restore it', async () => {
    const id = await newExam(s.offeringId, { name: 'ملغى هنا', cancelledAt: T('11-02T09:00') })
    const html = await asAdmin(id)
    expect(html).toContain(texts.state.CANCELLED)
    expect(has(html, messages.ui.save)).toBe(false)
    expect(has(html, texts.action.undo)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(false)
  })

  it('has no page for a wrong ID (13.7)', async () => {
    for (const id of [randomUUID(), 'x']) await expect(asAdmin(id)).rejects.toMatchObject(notFound)
  })
})

describe('the exam page of a teacher', () => {
  beforeEach(() => logIn(s.teacher))

  it('shows the dates of an official exam as text (9.2)', async () => {
    const html = await asTeacher(s.midterm)
    expect(html).not.toContain('type="date"')
    expect(html).toContain(`${labels.start}: `)
    expect(html).toContain('type="checkbox"') // The rest can be changed
    expect(has(html, texts.action.unpublish)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(false)
  })

  it('has the dates of a demo exam, and can cancel it', async () => {
    const html = await asTeacher(await newExam(s.offeringId))
    expect(html).toContain('type="date"')
    expect(has(html, texts.action.publish)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(true)
  })

  it('only shows an exam that a student has started (10.1)', async () => {
    await starts(s.midterm, s.students[0])
    const html = await asTeacher(s.midterm)
    expect(html).toContain(labels.started)
    expect(has(html, messages.ui.save)).toBe(false)
    for (const action of [texts.action.publish, texts.action.unpublish, texts.action.cancel]) expect(has(html, action)).toBe(false)
  })

  it('gives the same answer for a wrong ID and for an exam of another teacher', async () => {
    for (const id of [other.midterm, randomUUID(), 'x']) expect(await redirectOf(() => asTeacher(id))).toBe('/403')
    await db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: new Date('2026-10-01'), endedById: s.admin } })
    expect(await redirectOf(() => asTeacher(s.midterm))).toBe('/403')
    await db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: null, endedById: null } })
  })

  it('is only for teachers', async () => {
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      await logInAs(role)
      expect(await redirectOf(() => asTeacher(s.midterm))).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(() => asTeacher(s.midterm))).toBe('/login')
  })
})
