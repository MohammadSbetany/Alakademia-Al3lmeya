import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import PracticeExamPage from '@/app/student/practice/[id]/page'
import PracticeResultPage from '@/app/student/practice/[id]/result/page'
import PracticePage from '@/app/student/practice/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { saved } from '../academics/world'
import { newExam, publish } from '../exams/world'
import { logIn, logInAs } from '../setup/log-in'
import { banks, HOUR, made, save } from './world'

// The pages use the real clock
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({}),
  usePathname: () => '/',
}))

const t = messages.practice
const n = messages.practiceNew
beforeEach(clearCookies)

const list = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await PracticePage({ searchParams: Promise.resolve(query) }))
/** A midterm of this offering that is open now */
const openExam = async (offeringId: string) =>
  publish(await newExam(offeringId, { type: 'MIDTERM', percentage: 40 }), { startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) })

describe('the page of the practice exams', () => {
  let s: Awaited<ReturnType<typeof banks>>
  let done: string
  let open: string
  beforeAll(async () => {
    s = await banks(2, 5)
    done = await made(s.student, s.subjects[0], new Date())
    await saved(save(s.student, done, [], true, new Date()))
    open = await made(s.student, s.subjects[1], new Date())
    await saved(save(s.student, open, [[1, 1]], false, new Date()))
  })

  it('has the empty texts', async () => {
    await logInAs('STUDENT')
    const html = await list()
    expect(html).toContain(t.noSubjects)
    expect(html).not.toContain(t.action.new)
    await logIn((await banks(1, 1)).student)
    expect(await list({ page: 'x' })).toContain(t.empty)
  })

  it('has the unfinished one, the subjects and the scores, and no score while an exam is open', async () => {
    await logIn(s.student)
    let html = await list()
    expect(html).toContain('أُجيب عن 1 من 5')
    expect(html).toContain(`/student/practice/${open}"`)
    expect(html).toContain(`/student/practice/${done}/result`)
    expect(html).toContain('نتيجتك: 0 من 5')
    expect(html.match(new RegExp(`>${t.action.new}<`, 'g'))).toHaveLength(2)

    for (const offering of s.offerings) await openExam(offering)
    html = await list()
    expect(html).toContain('لديك امتحان مفتوح في هذه المادة: امتحان نصفي')
    expect(html).not.toContain('نتيجتك')
    expect(html).not.toContain(t.action.continue)
    expect(html).not.toContain(`>${t.action.new}<`)
    expect(html).toContain(`${n.count}: 5`)
  })

  it('folds the subjects of earlier years, so the history is not below all of them', async () => {
    const own = await banks(3, 5)
    await logIn(own.student)
    expect(await list()).not.toContain('<details')

    const action = await db.studentAction.create({ data: { studentId: own.student, createdAt: new Date() } })
    const end = (enrollments: { id: string; startedOn: Date }[]) => Promise.all(enrollments.map(({ id, startedOn }) =>
      db.enrollment.update({ where: { id }, data: { endedOn: startedOn, endKind: 'SUBJECT_REMOVED', endActionId: action.id } })))
    const [now, ...before] = await db.enrollment.findMany({ where: { studentId: own.student } })
    await end(before)
    const html = await list()
    const [folded] = /<details.*?<\/details>/s.exec(html)!
    expect(folded).toContain(n.earlierSubjects)
    expect(folded).not.toContain('open=""')
    expect(folded.match(new RegExp(`>${t.action.new}<`, 'g'))).toHaveLength(2)
    expect(html.match(new RegExp(`>${t.action.new}<`, 'g'))).toHaveLength(3)

    // Nothing else is left, so the page opens them
    await end([now])
    expect(await list()).toMatch(/<details open=""/)
  })

  it('is not for a teacher', async () => {
    await logInAs('TEACHER')
    expect(await redirectOf(list)).toBe('/403')
  })
})

describe('the page with the questions', () => {
  const openPage = async (id: string) => renderToStaticMarkup(await PracticeExamPage({ params: Promise.resolve({ id }) }))

  it('shows the same nothing for the ID of another student, an unknown one and no ID (7.3)', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0], new Date())
    await logIn(s.student)
    expect(await openPage(id)).toContain('السؤال 1 من 5')
    await logInAs('STUDENT')
    for (const wrong of [id, randomUUID(), 'x']) expect(await redirectOf(() => openPage(wrong))).toBe('/403')

    await logIn(s.student)
    await openExam(s.offerings[0])
    const closed = await openPage(id)
    expect(closed).toContain('لديك امتحان مفتوح في هذه المادة')
    expect(closed).not.toContain('type="radio"')
  })

  it('leads to the result after the submission', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0], new Date())
    await saved(save(s.student, id, [], true, new Date()))
    await logIn(s.student)
    expect(await redirectOf(() => openPage(id))).toBe(`/student/practice/${id}/result`)
  })
})

describe('the result page', () => {
  const openResult = async (id: string) => renderToStaticMarkup(await PracticeResultPage({ params: Promise.resolve({ id }) }))

  it('has the score and the questions, after 24 hours only the score, and during an exam only its text', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0], new Date())
    await logIn(s.student)
    expect(await redirectOf(() => openResult(id))).toBe(`/student/practice/${id}`)
    await saved(save(s.student, id, [[1, 1]], true, new Date()))
    let html = await openResult(id)
    expect(html).toMatch(/نتيجتك: [01] من 5/)
    expect(html).toContain('السؤال 5 من 5')
    expect(html).toContain(messages.examTaking.unanswered)

    // Made two days ago, so its 24 hours are over
    const earlier = new Date(Date.now() - 48 * HOUR)
    const old = await made(s.student, s.subjects[0], earlier)
    await saved(save(s.student, old, [], true, new Date(earlier.getTime() + HOUR)))
    html = await openResult(old)
    expect(html).toContain('نتيجتك: 0 من 5')
    expect(html).toContain(t.detailsGone)
    expect(html).not.toContain('السؤال 1')

    await openExam(s.offerings[0])
    html = await openResult(id)
    expect(html).toContain('لديك امتحان مفتوح في هذه المادة')
    expect(html).not.toContain('نتيجتك')
    expect(html).not.toContain('السؤال 1')

    await logInAs('STUDENT')
    for (const wrong of [id, 'x']) expect(await redirectOf(() => openResult(wrong))).toBe('/403')
  })
})
