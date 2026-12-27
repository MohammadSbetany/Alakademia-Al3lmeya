import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminOfferingPage from '@/app/admin/offerings/[id]/page'
import TeacherOfferingPage from '@/app/teacher/offerings/[id]/page'
import { getOfferingExams } from '@/lib/exams'
import { messages } from '@/lib/i18n'
import { logIn } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { subject } from '../academics/world'
import { newExam, school, type School } from './world'
import { db } from '@/lib/db'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const texts = messages.exams
type Query = Record<string, string>
const props = (id: string, query: Query) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })
const asAdmin = async (id: string, query: Query = {}) => renderToStaticMarkup(await AdminOfferingPage(props(id, query)))
const asTeacher = async (id: string, query: Query = {}) => renderToStaticMarkup(await TeacherOfferingPage(props(id, query)))
const links = (html: string, area: string) => [...html.matchAll(new RegExp(`href="/${area}/exams/([0-9a-f-]{36})"`, 'g'))].map((m) => m[1])
const button = (text: string) => `>${text}</button>`

let s: School
let other: School

beforeAll(async () => {
  s = await school(1)
  other = await school(0)
  // With the midterm and the final: 21 exams, one more than a page holds
  for (let i = 0; i < 19; i++) await newExam(s.offeringId)
})

beforeEach(clearCookies)

describe('the page of an offering of admin (13.5, 7.2, 7.3)', () => {
  beforeEach(async () => {
    await logIn(s.admin)
  })

  it('shows the exams of this offering only, 20 per page, and adds both kinds', async () => {
    const first = await asAdmin(s.offeringId)
    const second = await asAdmin(s.offeringId, { exams: '2' })
    expect(links(first, 'admin')).toHaveLength(20)
    expect(links(second, 'admin')).toHaveLength(1)
    const shown = [...links(first, 'admin'), ...links(second, 'admin')]
    expect(new Set(shown).size).toBe(21)
    expect(shown).toEqual(expect.arrayContaining([s.midterm, s.final]))
    expect(shown).not.toContain(other.midterm)
    expect(first).toContain(button(texts.action.add))
    expect(first).toContain(button(texts.action.addDemo))
    expect(findSecrets(first)).toEqual([])
  })

  it('says when there is no exam (13.6)', async () => {
    // Exams cannot be deleted, so an offering that never had one
    const { academicYearId } = await db.offering.findUniqueOrThrow({ where: { id: s.offeringId } })
    const { id } = await db.offering.create({
      data: { academicYearId, semester: 'FIRST', subjectId: await subject('مادة بلا امتحان') },
    })
    expect(await asAdmin(id)).toContain(texts.empty)
  })
})

describe('the page of an offering of its teacher', () => {
  it('shows its exams, adds only a demo exam, and links to the bank of the subject (7.3, 2.3)', async () => {
    await logIn(s.teacher)
    const html = await asTeacher(s.offeringId)
    expect(links(html, 'teacher')).toHaveLength(20)
    expect(links(await asTeacher(s.offeringId, { exams: '2' }), 'teacher')).toHaveLength(1)
    expect(html).toContain(button(texts.action.addDemo))
    expect(html).not.toContain(button(texts.action.add))
    expect(html).toContain(`href="/teacher/question-bank/${s.subjectId}"`)
  })

  it('shows nothing to the teacher of another offering (14.3)', async () => {
    await logIn(other.teacher)
    expect(await redirectOf(() => asTeacher(s.offeringId))).toBe('/403')
  })
})

describe('the list of exams of an offering (14.3)', () => {
  it('is empty for a teacher who does not teach it, or does not anymore', async () => {
    const own = await school(0)
    const list = (id: string) => getOfferingExams({ id, role: 'TEACHER' }, own.offeringId, {})
    expect((await list(own.teacher)).total).toBe(2)
    expect(await list(other.teacher)).toMatchObject({ total: 0, rows: [] })
    await db.teacherAssignment.updateMany({
      where: { offeringId: own.offeringId }, data: { endedOn: new Date('2026-10-01'), endedById: own.admin },
    })
    expect(await list(own.teacher)).toMatchObject({ total: 0, rows: [] })
  })
})
