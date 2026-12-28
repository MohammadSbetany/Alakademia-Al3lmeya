import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import StudentDashboardPage from '@/app/student/dashboard/page'
import StudentExamsPage from '@/app/student/exams/page'
import { db } from '@/lib/db'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { newExam, newMakeup, publish, school, type School } from '../exams/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { newAttempt, submitted } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/student/exams',
  useRouter: () => ({}),
}))

const t = messages.examTaking
const NOW = Date.now()
/** Hours from now */
const at = (hours: number) => new Date(NOW + hours * 3_600_000)

const list = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await StudentExamsPage({ searchParams: Promise.resolve(query) }))
const dashboard = async () => renderToStaticMarkup(await StudentDashboardPage())

let s: School
let ali: string
let sara: string
const newDemo = async (name: string, from: number, to: number) => {
  const id = await newExam(s.offeringId, { name })
  await publish(id, { startsAt: at(from), endsAt: at(to), durationMinutes: 30 })
  return id
}
beforeAll(async () => {
  s = await school(2)
  ;[ali, sara] = s.students
})
/** The groups and names, in the order of the page */
const order = (html: string) =>
  [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>|text-primary">([^<]+)<\/span>/g)].map(([, group, title]) => group ?? title.split(' - ')[0])

describe('the exams of a student', () => {
  it('say when there are none', async () => {
    await logIn(ali)
    const html = await list()
    expect(html).toContain(t.none)
    expect(order(html)).toEqual([])
    expect(await dashboard()).not.toContain(t.runningNow)
    expect(await dashboard()).toContain('href="/student/exams"')
  })

  it('stand in three groups, each with its own pages', async () => {
    const old: string[] = []
    for (let i = 1; i <= 21; i += 1) old.push(`old ${i}.`), await newDemo(`old ${i}.`, -100 - i, -90 - i)
    await newDemo('far', 50, 52)
    await newDemo('near', 5, 6)
    await newDemo('open', -1, 2)
    await publish(s.midterm, { startsAt: at(-200), endsAt: at(-190) })
    await newMakeup(s, ali, at(-1), at(1))
    await newExam(s.offeringId, { name: 'draft' })
    await logIn(ali)

    const html = await list()
    const midterm = messages.exams.type.MIDTERM
    expect(order(html)).toEqual([t.group.NOW, midterm, 'open', t.group.NEXT, 'near', 'far', t.group.PAST, ...old.slice(0, 20)])
    for (const text of [t.makeup, t.demo, t.state.OPEN, t.state.NOT_YET, t.state.VISIBLE, formatDateTime(at(5)), formatDateTime(at(6)), `${messages.examTakingNew.duration}: ${fillText(messages.examTakingNew.minutes, { count: 30 })}`]) expect(html).toContain(text)
    expect(html).toContain('href="/student/exams?past=2"')
    expect(html).not.toContain(t.none)
    expect(order(await list({ past: '2' })).at(-1)).toBe('old 21.')
    expect(order(await list({ past: 'x', next: '99' }))).toEqual(order(html))
    expect(findSecrets(html)).toEqual([])
    // Sara has no makeup exam
    await logIn(sara)
    expect(order(await list()).slice(0, 2)).toEqual([t.group.NOW, 'open'])
  })

  it('show the running one at the top of both pages, only to its student', async () => {
    const id = await newDemo('running', -0.5, 3)
    const attemptId = await newAttempt(id, ali, { startedAt: at(-0.2), endsAt: at(0.5) })
    await logIn(ali)
    for (const page of [list, dashboard]) {
      const html = await page()
      expect(html.indexOf(t.runningNow)).toBeGreaterThan(-1)
      expect(html.indexOf(t.runningNow)).toBeLessThan(html.indexOf('</ul>', html.indexOf('</h1>')))
      expect(html).toContain(`href="/exams/${id}/attempt"`)
      expect(html).toMatch(/>(30:00|29:\d\d)</)
      expect(html).toContain('running - ')
      expect(html).not.toContain(attemptId)
    }
    await logIn(sara)
    for (const page of [list, dashboard]) expect(await page()).not.toContain(t.runningNow)
    // The time is over
    await db.examAttempt.update({ where: { id: attemptId }, data: { endsAt: at(-0.01) } })
    await logIn(ali)
    for (const page of [list, dashboard]) expect(await page()).not.toContain(t.runningNow)
    expect(await list()).toContain(`>${t.state.TIME}<`)
    expect(await list()).not.toContain(t.state.ENDED)
    await submitted(attemptId, at(-0.1))
    expect(await list()).toContain(`>${t.state.ENDED}<`)
    expect(await list()).not.toContain(t.state.TIME)
  })

  it('are only for students', async () => {
    for (const role of ['ADMIN', 'TEACHER'] as const) {
      await logInAs(role)
      expect(await redirectOf(() => list())).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(() => list())).toBe('/login')
  })
})
