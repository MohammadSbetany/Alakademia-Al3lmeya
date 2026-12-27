import '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, expect, it, vi } from 'vitest'
import AdminExamPage from '@/app/admin/exams/[id]/page'
import TeacherExamPage from '@/app/teacher/exams/[id]/page'
import { ExamLink } from '@/components/exams/ExamLink'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { newExam, publish, school, type School } from '../exams/world'
import { logIn } from '../setup/log-in'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({}),
}))
// It shows nothing before the browser has the page, so here only whether it is there, and with what
vi.mock('@/components/exams/ExamLink', () => ({ ExamLink: vi.fn(() => null) }))

const at = (hours: number) => new Date(Date.now() + hours * 3_600_000)
let s: School
beforeAll(async () => { s = await school(1) })

async function links(examId: string) {
  const found: unknown[] = []
  for (const [user, Page] of [[s.admin, AdminExamPage], [s.teacher, TeacherExamPage]] as const) {
    vi.mocked(ExamLink).mockClear()
    await logIn(user)
    renderToStaticMarkup(await Page({ params: Promise.resolve({ id: examId }) }))
    found.push(...vi.mocked(ExamLink).mock.calls.map(([props]) => props))
  }
  return found
}

it('is on both exam pages while the exam runs', async () => {
  const [startsAt, endsAt] = [at(-1), at(1)]
  await publish(s.midterm, { startsAt, endsAt })
  const { name: subject } = await db.subject.findUniqueOrThrow({ where: { id: s.subjectId } })
  const props = { examId: s.midterm, name: messages.exams.type.MIDTERM, subject, endsAt: endsAt.toISOString() }
  expect(await links(s.midterm)).toEqual([props, props])
})

it.each<[string, Prisma.ExamUncheckedUpdateInput]>([
  ['before the start', { startsAt: at(1), endsAt: at(2) }],
  ['after the end', { startsAt: at(-2), endsAt: at(-1) }],
  ['on a draft', { startsAt: at(-1), endsAt: at(1), publishedAt: null }],
  ['on a cancelled exam', { startsAt: at(-1), endsAt: at(1), cancelledAt: at(-1) }],
])('is not there %s', async (_, data) => {
  const id = await newExam(s.offeringId)
  await publish(id, data)
  expect(await links(id)).toEqual([])
})
