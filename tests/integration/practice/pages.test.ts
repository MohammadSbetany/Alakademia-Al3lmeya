import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import PracticePage from '@/app/student/practice/page'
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

  it('is not for a teacher', async () => {
    await logInAs('TEACHER')
    expect(await redirectOf(list)).toBe('/403')
  })
})
