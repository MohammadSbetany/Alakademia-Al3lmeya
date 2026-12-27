import { clearCookies } from '../setup/next-mocks'
import { renderToReadableStream } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { fillWithZeroAction, releaseGradesAction } from '@/app/actions/grade-release'
import ReleasePage from '@/app/admin/grades/release/page'
import { db } from '@/lib/db'
import { ACTIVITIES } from '@/lib/grades'
import { fillText, messages } from '@/lib/i18n'
import { itIsAnAdminAction } from '../academics/action-checks'
import { codes, fingerprints } from '../academics/world'
import { itIsOnlyForAdmins, logIn } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { fill, gradeSchool, past, sit } from './world'

const KEY = 'a@1'
const KEYS = [KEY, 'b@1']
const texts = messages.grades
const NOBODY = '00000000-0000-4000-8000-000000000000'
beforeEach(clearCookies)

const releasePage = (query: Record<string, string> = {}) => () => ReleasePage({ searchParams: Promise.resolve(query) })
/** The list loads in its own Suspense part, so the whole stream is read */
async function html(page: () => Promise<React.ReactNode>): Promise<string> {
  const stream = await renderToReadableStream(await page())
  await stream.allReady
  return new Response(stream).text()
}
const textOf = async (page: () => Promise<React.ReactNode>) => (await html(page)).replaceAll('\u200e', '').replace(/<!-- -->/g, '')
const nameOf = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
const releases = () => db.gradeRelease.count({ where: { endedAt: null } })

/** Two subjects. The first student is complete in both, the second one misses the activities */
async function school() {
  const s = await gradeSchool(2, KEYS)
  await past(s)
  const [ready, missing] = s.students
  for (const key of KEYS) {
    await fill(s, ready, key, 10, 20, '15')
    for (const exam of [s.exams[key].midterm, s.exams[key].final]) await sit(missing.id, exam, 10)
  }
  return { s, ready, missing }
}

describe('the release page', () => {
  itIsOnlyForAdmins(releasePage())

  it('shows the total, the three numbers and the missing parts of each offering (6.2, 6.5)', async () => {
    const { s, ready, missing } = await school()
    await logIn(s.admin)
    const page = await textOf(releasePage({ year: s.yearId, semester: 'FIRST', class: s.c.id }))
    for (const text of [
      fillText(texts.total, { total: 100 }), fillText(texts.counts, { ready: 1, notReady: 1, released: 0 }),
      fillText(texts.notReady, { parts: texts.activities }), await nameOf(ready.id), await nameOf(missing.id), s.c.name,
    ]) expect(page).toContain(text)
    expect(findSecrets(page)).toEqual([])
    expect(page).not.toContain('0599')
  })

  it('keeps the chosen filters, and takes a wrong value as no filter', async () => {
    const { s } = await school()
    await logIn(s.admin)
    const chosen = await html(releasePage({ year: s.yearId, semester: 'FIRST', class: s.c.id, ready: '1' }))
    for (const value of [s.yearId, 'FIRST', s.c.id]) expect(chosen).toMatch(new RegExp(`value="${value}" selected=""`))
    expect(chosen).toMatch(/name="ready"[^>]*checked=""/)
    expect(await textOf(releasePage({ year: s.yearId, semester: 'SECOND' }))).toContain(messages.readyResults.noneFound)
    const wrong = await textOf(releasePage({ year: 'x', semester: 'x', class: '%00', page: '-1' }))
    expect(wrong).toContain(fillText(texts.counts, { ready: 1, notReady: 1, released: 0 }))
  })
})

describe('releaseGradesAction', () => {
  const offerings = [{ offeringId: NOBODY, ready: [NOBODY] }]
  itIsAnAdminAction(releaseGradesAction, () => ({ offerings, confirmed: [] }), [
    { offerings: [{ offeringId: 'x', ready: [] }] }, { offerings: [{ offeringId: NOBODY, ready: ['x'] }] },
    { offerings: Array(61).fill(offerings[0]) }, { offerings: [{ offeringId: NOBODY, ready: Array(1001).fill(NOBODY) }] },
    { offerings: [{ offeringId: NOBODY }] }, { confirmed: undefined },
  ])

  it('releases several offerings in one action, after W47, and says when nothing is complete (6.1, 6.4, 6.7)', async () => {
    const { s, ready } = await school()
    await logIn(s.admin)
    expect(codes(await releaseGradesAction({ offerings: [], confirmed: [] }))).toBe('grades.nothingReady')
    const input = { offerings: KEYS.map((key) => ({ offeringId: s.c.o[key], ready: [ready.e[key]] })), confirmed: [] as string[] }
    const asked = await releaseGradesAction(input)
    expect(asked).toMatchObject({ warnings: [{ warnings: [{ code: 'W47' }] }, { warnings: [{ code: 'W47' }] }] })
    expect(await releases()).toBe(0)
    expect(await releaseGradesAction({ ...input, confirmed: fingerprints(asked) })).toEqual({ success: true, data: { released: 2 } })
    expect(await releases()).toBe(2)
  })
})

describe('fillWithZeroAction', () => {
  const input = { offeringId: NOBODY, missing: { [NOBODY]: [ACTIVITIES] }, confirmed: [] }
  itIsAnAdminAction(fillWithZeroAction, () => input, [
    { offeringId: 'x' }, { missing: { x: [ACTIVITIES] } }, { missing: { [NOBODY]: [] } }, { missing: { [NOBODY]: ['x'] } },
    { missing: Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, [ACTIVITIES]])) },
    { confirmed: undefined },
  ])
})
