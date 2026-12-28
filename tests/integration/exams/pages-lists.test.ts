import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import AdminExamsPage from '@/app/admin/exams/page'
import AdminExamPage from '@/app/admin/exams/[id]/page'
import TeacherExamsPage from '@/app/teacher/exams/page'
import { FollowUpCount } from '@/components/exams/FollowUpCount'
import { db } from '@/lib/db'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { klass, year } from '../academics/world'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { newExam, newQuestion, NOVEMBER, publish, putIn, school, type School } from './world'

const texts = messages.exams
type Query = Record<string, string>
const props = (query: Query) => ({ searchParams: Promise.resolve(query) })
const asAdmin = async (query: Query = {}) => renderToStaticMarkup(await AdminExamsPage(props(query)))
const asTeacher = async (query: Query = {}) => renderToStaticMarkup(await TeacherExamsPage(props(query)))
// Only the cards: the table of a computer comes after them (13.9)
const cards = (html: string) => html.split('<li').map((part) => part.split('</li>')[0]).filter((part) => /href="\/(admin|teacher)\/exams\/[0-9a-f-]{36}"/.test(part))
const card = (html: string, id: string) => cards(html).find((part) => part.includes(id))!

let s: School
let other: School
let demo: string
let yearId: string

beforeAll(async () => {
  s = await school(0)
  other = await school(0)
  demo = await newExam(s.offeringId, { name: 'الوحدة الأولى' })
  await putIn(demo, await newQuestion(s))
  await publish(demo)
  yearId = (await db.offering.findUniqueOrThrow({ where: { id: s.offeringId } })).academicYearId
})

beforeEach(clearCookies)

describe('the list of admin', () => {
  beforeEach(async () => {
    await logInAs('ADMIN')
  })
  itIsOnlyForAdmins(() => asAdmin())

  it('shows every field of an exam, with type and state as text (13.4, 7.4)', async () => {
    const html = await asAdmin({ year: yearId })
    const subject = (await db.subject.findUniqueOrThrow({ where: { id: s.subjectId } })).name
    const klass = (await db.class.findUniqueOrThrow({ where: { id: s.classId } })).name
    const shown = card(html, demo)
    for (const part of [
      `${texts.type.DEMO}: الوحدة الأولى`, subject, klass, texts.state.RELEASED, formatDateTime(NOVEMBER.startsAt),
      formatDateTime(NOVEMBER.endsAt), `${messages.examsNew.duration}: 60`, fillText(messages.questionBankNew.count, { count: 1 }),
    ]) {
      expect(shown).toContain(part)
    }
    expect(shown).not.toContain('ينقصه')
    const list = Object.values(messages.examsNew.missing).join(messages.ui.listSeparator)
    expect(card(html, s.midterm)).toContain(fillText(messages.examsNew.missingLine, { list }))
    expect(card(html, s.midterm)).toContain(texts.state.DRAFT)
    // The line says it: no empty rows for the start, the end and the duration
    for (const label of [messages.examsNew.start, messages.examsNew.end, messages.examsNew.duration]) {
      expect(card(html, s.midterm)).not.toContain(`${label}: `)
    }
    expect(findSecrets(html)).toEqual([])
  })

  it('filters by class, subject, type and state, and drops a class of another year (13.1)', async () => {
    const found = async (query: Query) => cards(await asAdmin({ year: yearId, ...query })).length
    expect(await found({})).toBe(5)
    expect(await found({ subject: s.subjectId })).toBe(3)
    expect(await found({ class: other.classId })).toBe(2)
    expect(await found({ type: 'DEMO' })).toBe(1)
    expect(await found({ state: 'DRAFT' })).toBe(4)
    expect(await found({ class: s.offeringId, subject: '', type: 'x' })).toBe(5)
    expect(await asAdmin({ year: yearId, semester: 'SECOND' })).toContain(texts.empty)
  })

  it('has the exams that need a follow-up, and their number (13.2)', async () => {
    const html = await asAdmin({ followUp: 'yes' })
    expect(cards(html)).toHaveLength(4)
    expect(html).not.toContain(demo)
    const { id } = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' } })
    expect(await FollowUpCount({ adminId: id })).toBe(fillText(messages.examsNew.examCount, { count: 4 }))
  })
})

describe('the list of a teacher', () => {
  it('is only for teachers', async () => {
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      await logInAs(role)
      expect(await redirectOf(() => asTeacher())).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(() => asTeacher())).toBe('/login')
  })

  it('has only the exams of own offerings, also with other filters in the address (13.3)', async () => {
    await logIn(s.teacher)
    for (const query of [{} as Query, { class: other.classId, year: yearId, followUp: 'yes', subject: '' }]) {
      const html = await asTeacher(query)
      expect(cards(html)).toHaveLength(3)
      expect(html).not.toContain(other.midterm)
      expect(html).not.toContain('name="year"')
      expect(findSecrets(html)).toEqual([])
    }
    expect(await asTeacher({ subject: other.subjectId })).toContain(texts.empty)
  })

  it('shows 20 exams on a page (13.6)', async () => {
    const t = await school(0)
    for (let i = 0; i < 20; i++) await newExam(t.offeringId)
    await logIn(t.teacher)
    expect(cards(await asTeacher())).toHaveLength(20)
    const second = await asTeacher({ page: '2' })
    expect(cards(second)).toHaveLength(2)
    expect(second).toContain('href="/teacher/exams"')
  })
})

it('only admin sees that a changed semester leaves an exam outside, and the exam stays as it is (9.4)', async () => {
  const yearId = await year(2028)
  const c = await klass(yearId, 1, ['مادة أخرى@1'])
  const id = await newExam(c.all[0], { name: 'نهاية الفصل' })
  await publish(id, { startsAt: new Date('2029-01-10T09:00:00Z'), endsAt: new Date('2029-01-10T12:00:00Z') })
  const teacher = await logInAs('TEACHER')
  const admin = await logInAs('ADMIN')
  await db.teacherAssignment.create({
    data: { offeringId: c.all[0], teacherId: teacher.id, startedOn: new Date('2028-09-01'), startedById: admin.id },
  })
  const pages = async () => [
    card(await asAdmin({ year: yearId }), id),
    renderToStaticMarkup(await AdminExamPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })),
  ]
  const exam = () => db.exam.findUniqueOrThrow({ where: { id } })
  const [before, outside] = [await exam(), messages.examsNew.outsideSemester]
  for (const html of await pages()) expect(html).not.toContain(outside)

  await db.academicYear.update({ where: { id: yearId }, data: { semester1End: new Date('2029-01-09') } })
  for (const html of await pages()) expect(html).toContain(outside)
  expect(await exam()).toEqual(before)
  await logIn(teacher.id)
  expect(card(await asTeacher(), id)).not.toContain(outside)
})
