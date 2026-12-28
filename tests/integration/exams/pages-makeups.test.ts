import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminExamPage from '@/app/admin/exams/[id]/page'
import MakeupRequestsPage from '@/app/admin/makeup-requests/page'
import TeacherExamPage from '@/app/teacher/exams/[id]/page'
import { RequestCount } from '@/components/exams/RequestCount'
import { db } from '@/lib/db'
import { makeupRequests } from '@/lib/db/queries/exam-pages'
import { fillText, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { newAttempt, newMakeup, newRequest, published, school, T, type School } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const labels = messages.examsNew
const requests = async () =>
  renderToStaticMarkup(await MakeupRequestsPage({ searchParams: Promise.resolve({}) }))
const props = (id: string) => ({ params: Promise.resolve({ id }) })

let s: School
let name: string
let second: string

beforeAll(async () => {
  s = await school(2)
  await published(s, 1)
  const names = await Promise.all(s.students.map((id) => db.user.findUniqueOrThrow({ where: { id } })))
  ;[name, second] = names.map((user) => user.fullName)
})

beforeEach(async () => {
  clearCookies()
  await logInAs('ADMIN')
})

describe('the page of the requests', () => {
  itIsOnlyForAdmins(() => requests())

  it('says that there are none (11.9)', async () => {
    expect(await requests()).toContain(messages.makeups.noRequests)
  })

  it('has each request with student, exam, reason and start, and the dashboard its number', async () => {
    await newRequest(s, s.students[0])
    const html = await requests()
    for (const part of [name, 'مرض', messages.exams.type.MIDTERM, labels.studentNotStarted, labels.action.accept]) {
      expect(html).toContain(part)
    }
    expect(html).toContain(`href="/admin/exams/${s.midterm}"`)
    expect(findSecrets(html)).toEqual([])
    const { id } = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' } })
    expect(await RequestCount({ adminId: id })).toBe(fillText(labels.requestCount, { count: 1 }))
  })
})

/** The heading. The reason why the results wait has the same words, and a teacher may read it */
const REQUESTS = `>${labels.requests}</h`

describe('the makeup exams on the exam page', () => {
  beforeAll(async () => {
    await newMakeup(s, s.students[1], T('11-20T09:00'), T('11-20T12:00'))
  })

  it('has for admin the requests, the students and the actions', async () => {
    const html = renderToStaticMarkup(await AdminExamPage(props(s.midterm)))
    for (const part of [REQUESTS, labels.makeups, second, labels.action.give, labels.action.change, 'مرض']) {
      expect(html).toContain(part)
    }
  })

  it('has for a teacher only names, classes and dates (11.11)', async () => {
    await logIn(s.teacher)
    const html = renderToStaticMarkup(await TeacherExamPage(props(s.midterm)))
    expect(html).toContain(second)
    // Only a request. "محاولات الطلاب" names every student of the exam (exam-taking 12.1), so it is left out here
    const rest = html.replace(/<section aria-labelledby="attempts".*?<\/section>/s, '')
    expect(rest).not.toBe(html)
    expect(rest).not.toContain(name)
    for (const part of ['مرض', REQUESTS, labels.action.give, labels.action.change]) expect(html).not.toContain(part)
    expect(await redirectOf(() => requests())).toBe('/403')
  })
})

describe('the order of the requests', () => {
  it('is: the oldest undecided one first, then the one that was decided last, and each says whether its student started', async () => {
    const other = await school(5)
    await published(other, 1)
    const [lateOpen, earlyOpen, decidedFirst, decidedLast, started] = other.students
    const times: [string, string, string | null][] = [
      [lateOpen, '11-12T09:00', null], [earlyOpen, '11-11T09:00', null],
      [decidedFirst, '11-13T09:00', '11-14T09:00'], [decidedLast, '11-11T09:00', '11-16T09:00'], [started, '11-11T10:00', '11-15T09:00'],
    ]
    for (const [studentId, sent, decided] of times) {
      const id = await newRequest(other, studentId)
      await db.makeupRequest.update({
        where: { id },
        data: { createdAt: T(sent), ...(decided && { decision: 'REJECTED', decidedAt: T(decided), decidedById: other.admin }) },
      })
    }
    await newAttempt(other.midterm, started)

    const { rows } = await makeupRequests(db, { id: other.admin, role: 'ADMIN' }, 1)
    const ours = rows.filter((row) => row.examId === other.midterm)
    expect(ours.map((row) => row.studentId)).toEqual([earlyOpen, lateOpen, decidedLast, started, decidedFirst])
    expect(ours.filter((row) => row.started).map((row) => row.studentId)).toEqual([started])
  })
})
