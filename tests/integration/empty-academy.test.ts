import { clearCookies } from './setup/next-mocks'
import type { ReactNode } from 'react'
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AcademicYearPage from '@/app/admin/academic-years/[id]/page'
import AddStudentsPage from '@/app/admin/classes/[id]/students/add/page'
import AddSubjectPage from '@/app/admin/classes/[id]/subjects/add/page'
import CreateClassPage from '@/app/admin/classes/create/page'
import ReleasePage from '@/app/admin/grades/release/page'
import OfferingPage from '@/app/admin/offerings/[id]/page'
import RecitationsPage from '@/app/admin/recitations/page'
import SingleSubjectPage from '@/app/admin/students/[id]/subjects/add/page'
import TeacherOfferingPage from '@/app/teacher/offerings/[id]/page'
import type { Role } from '@/generated/prisma/client'
import { FirstStep } from '@/components/academics/FirstStep'
import { db } from '@/lib/db'
import { findSetupStep } from '@/lib/db/queries/academic-lists'
import { messages } from '@/lib/i18n'
import { klass, subject, user, year } from './academics/world'
import { teach } from './lectures/world'
import { logIn, logInAs } from './setup/log-in'
import { removeUsers } from './setup/people'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

// The first days of the real site: one admin and nothing else, and then one thing after the other.
// The tests follow each other on one database

const texts = messages.academics
const hint = messages.emptyHint

type Page = (props: { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }) => Promise<ReactNode>
/** Every page whose address has no ID */
const files = import.meta.glob<Page>('../../src/app/**/page.tsx', { import: 'default' })
const pages = Object.entries(files)
  .map(([file, load]) => ({ path: file.replace('../../src/app', '').replace('/page.tsx', ''), load }))
  .filter(({ path }) => !path.includes('[') && !['', '/login', '/403', '/books/problem'].includes(path))

/** With the parts that arrive later */
async function draw(page: unknown, params: Record<string, string> = {}, query: Record<string, string> = {}) {
  const stream = await renderToReadableStream(await (page as Page)({ params: Promise.resolve(params), searchParams: Promise.resolve(query) }))
  await stream.allReady
  return new Response(stream).text()
}

/** What a list shows when nothing exists: the text, the second line, and the link, only for admin */
const EMPTY: Record<string, [text: string, hint: string, href?: string]> = {
  '/admin/academic-years': [texts.new.noYears, hint.year],
  '/admin/subjects': [texts.new.noSubjects, hint.subject],
  '/admin/classes': [texts.new.noYears, hint.yearFirst, '/admin/academic-years'],
  '/admin/classes/create': [texts.new.noYears, hint.yearFirst, '/admin/academic-years'],
  '/admin/waiting': [texts.new.noWaiting, hint.waiting],
  '/admin/books': [texts.new.noSubjects, hint.books, '/admin/subjects'],
  '/admin/lectures': [messages.lectures.noLectures, hint.lectures, '/admin/classes'],
  '/admin/lectures/missing': [messages.lectures.noLectures, hint.missing],
  '/admin/question-bank': [texts.new.noSubjects, hint.banks, '/admin/subjects'],
  '/admin/exams': [messages.exams.empty, hint.exams, '/admin/classes'],
  '/admin/makeup-requests': [messages.makeups.noRequests, hint.requests],
  '/admin/ready-results': [messages.readyResults.none, hint.ready],
  '/admin/question-reports': [messages.questionReports.empty, hint.reports],
  '/admin/continued-warnings': [messages.continuedWarnings.empty, messages.continuedWarnings.emptyHint],
  '/admin/grades/release/last': [messages.grades.noRelease, hint.lastRelease],
  '/admin/grades/results': [texts.new.nothingFound, hint.results],
  '/admin/grades/decisions': [texts.new.nothingFound, hint.decisions],
  '/admin/recitations': [texts.new.noYears, hint.yearFirst, '/admin/academic-years'],
  '/teacher/dashboard': [texts.note.noAssignments, hint.assigned],
  '/student/dashboard': [texts.note.noCurrentSubjects, hint.enrolled],
  '/teacher/offerings': [texts.note.noAssignments, hint.assigned],
  '/teacher/lectures': [texts.note.noAssignments, hint.assigned],
  '/teacher/question-bank': [texts.note.noAssignments, hint.assigned],
  '/teacher/exams': [messages.exams.empty, hint.teacherExams],
  '/student/classes': [texts.note.noClasses, hint.enrolled],
  '/student/subjects': [texts.note.noCurrentSubjects, hint.enrolled],
  '/student/lectures': [messages.lectures.noNextLectures, hint.ownLectures],
  '/student/attendance': [messages.lectures.noPastLectures, hint.attendance],
  '/student/exams': [messages.examTaking.none, hint.ownExams],
  '/student/grades': [messages.grades.none, hint.ownGrades],
  '/student/practice': [messages.practice.noSubjects, hint.enrolled],
}
/** These have no list, or two kinds of an empty one (below) */
const WITHOUT_LIST = [
  '/admin/dashboard', '/admin/accounts', '/admin/accounts/create', '/admin/accounts/create-many', '/admin/site-status', '/admin/grades/release',
]

/** The text with its second line, and at most this one link */
function expectNote(html: string, [text, second, href]: [string, string, string?]) {
  const note = new RegExp(`<div><p>${text}</p><p class="text-muted">${second}</p></div>(?:<a [^>]*href="([^"]*)")?`).exec(html)
  expect(note, `${text} / ${second}`).not.toBeNull()
  expect(note![1]).toBe(href)
}

beforeEach(clearCookies)

describe('without anything', () => {
  it('has one admin and nothing else', async () => {
    expect([await db.academicYear.count(), await db.subject.count(), await db.class.count(), await db.offering.count()]).toEqual([0, 0, 0, 0])
    expect(pages.map(({ path }) => path).filter((path) => path !== '/books' && !EMPTY[path] && !WITHOUT_LIST.includes(path))).toEqual([])
  })

  const cases = (['ADMIN', 'TEACHER', 'STUDENT'] as Role[]).flatMap((role) =>
    pages.filter(({ path }) => path.startsWith(`/${role.toLowerCase()}/`) || (path === '/books' && role !== 'ADMIN')).map((page) => ({ role, ...page })))

  it.each(cases)('$path for the $role says why it is empty and what comes next', async ({ role, path, load }) => {
    await logInAs(role)
    const page = await load()
    const html = await draw(page)
    const expected = path === '/books'
      ? [messages.books.empty, role === 'STUDENT' ? hint.studentBooks : hint.teacherBooks] as [string, string]
      : EMPTY[path]
    if (expected) expectNote(html, expected)
    // A page number above the last page, too
    for (const shown of [html, await draw(page, {}, { page: '99', followUp: 'yes', ready: '1' })]) {
      const words = shown.replace(/<script[^]*?<\/script>|<[^>]+>/g, ' ')
      expect(words).not.toMatch(/NaN|undefined|null|Infinity|\{\w+\}|Invalid/)
    }
  })

  it('shows no release button without an offering', async () => {
    await logInAs('ADMIN')
    const html = await draw(ReleasePage)
    expectNote(html, [hint.noOfferings, hint.offerings, '/admin/classes'])
    expect(html).toMatch(/<div class="[^"]*" hidden="">/)
    expectNote(await draw(ReleasePage, {}, { ready: '1' }), [messages.readyResults.noneFound, hint.release])
  })
})

describe('step by step', () => {
  const step = async () => renderToStaticMarkup(await FirstStep())

  it('leads admin from one step to the next, in the order of the guide', async () => {
    // The tests above logged in as everyone
    await db.session.deleteMany()
    const others = await db.user.findMany({ where: { role: { not: 'ADMIN' } }, select: { id: true } })
    await removeUsers(db, others.map(({ id }) => id))
    const admin = await user('ADMIN', 'First')
    expect(await step()).toContain('href="/admin/academic-years"')

    const y = await year(2026)
    expect(await step()).toContain('href="/admin/subjects"')
    await logIn(admin)
    expectNote(await draw(CreateClassPage), [texts.new.noSubjects, hint.subjectsLater, '/admin/subjects'])
    expect(await draw(AcademicYearPage, { id: y })).toMatch(new RegExp(`${texts.note.noFirstYearClass}</p><a [^>]*href="/admin/classes/create"`))
    expectNote(await draw(RecitationsPage), [texts.new.noClassesYet, hint.recitationClass, '/admin/classes/create'])

    const empty = await klass(y, 1, [])
    expectNote(await draw(AddSubjectPage, { id: empty.id }), [texts.new.noSubjects, hint.subjectsFirst, '/admin/subjects'])
    expect(await findSetupStep(db)).toBe('subjects')
    await subject('فقه')
    expect(await findSetupStep(db)).toBe('teachers')
    const add = await draw(AddStudentsPage, { id: empty.id })
    expectNote(add, [hint.noStudentAccounts, hint.studentAccounts, '/admin/accounts/create'])
    expectNote(add, [texts.new.noSubjects, hint.classSubjects, `/admin/classes/${empty.id}/subjects/add`])

    const { all: [offering] } = await klass(y, 1, ['فقه@1'])
    const page = await draw(OfferingPage, { id: offering })
    expectNote(page, [texts.pages.noTeacherAccounts, hint.teacherAccounts, '/admin/accounts/create'])
    expectNote(page, [texts.new.noStudentsInOffering, hint.offeringStudents])
    expectNote(page, [messages.lectures.noLectures, hint.offeringLectures])

    const teacher = await user('TEACHER', 'New')
    expect(await findSetupStep(db)).toBe('students')
    await teach(offering, teacher)
    clearCookies()
    await logIn(teacher)
    const theirs = await draw(TeacherOfferingPage, { id: offering })
    expectNote(theirs, [texts.new.noStudentsInOffering, hint.adminAddsStudents])
    expectNote(theirs, [messages.lectures.noLectures, hint.adminAddsLectures])
    expect(theirs).not.toContain('/admin/')

    const student = await user('STUDENT', 'New student')
    expect(await FirstStep()).toBeNull()
    clearCookies()
    await logIn(admin)
    expect(await draw(SingleSubjectPage, { id: student })).toContain('فقه')
  })
})
