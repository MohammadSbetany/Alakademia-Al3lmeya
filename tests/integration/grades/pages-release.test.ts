import { clearCookies } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToReadableStream } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fillWithZeroAction, releaseGradesAction } from '@/app/actions/grade-release'
import LastReleasePage from '@/app/admin/grades/release/last/page'
import ReleasePage from '@/app/admin/grades/release/page'
import { getWaitingPage } from '@/lib/academics'
import { recordYearResult } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { yearOutcome } from '@/lib/db/queries/year-outcome'
import { ACTIVITIES } from '@/lib/grades'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { itIsAnAdminAction } from '../academics/action-checks'
import { codes, fingerprints, insist, klass, member, saved, type TestClass } from '../academics/world'
import { itIsOnlyForAdmins, logIn } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { asAdmin, fill, gradeSchool, past, sit, type School } from './world'

vi.mock('@/lib/db/queries/year-outcome', { spy: true })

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

describe('the page of the last release', () => {
  itIsOnlyForAdmins(LastReleasePage)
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
    expect(await releaseGradesAction({ ...input, confirmed: fingerprints(asked) })).toEqual({ success: true, data: { released: 2, year: null } })
    expect(await releases()).toBe(2)
  })
})

describe('the summary of the year (10.13)', () => {
  const LAST = 'b@2'
  /** Students of one class whose only subject is released now, with the summary. `grades`: of both exams and the activities */
  async function releaseYear(studyYear: number, grades: (0 | 20)[], before: (s: School) => Promise<void> = async () => {}) {
    const s = await gradeSchool(grades.length, [LAST], { studyYear })
    await past(s)
    for (const [i, points] of grades.entries()) await fill(s, s.students[i], LAST, points, points, String(points))
    await before(s)
    await logIn(s.admin)
    const input = { offerings: [{ offeringId: s.c.o[LAST], ready: s.students.map((x) => x.e[LAST]) }], confirmed: [] as string[] }
    const asked = await releaseGradesAction(input)
    const answer = !asked.success && 'warnings' in asked ? await releaseGradesAction({ ...input, confirmed: fingerprints(asked) }) : asked
    return { s, answer, again: () => releaseGradesAction({ ...input, confirmed: [] }) }
  }
  const connect = async (s: School, studyYear: number) => {
    const next = await klass((await gradeSchool(0, [], { start: 2027 })).yearId, studyYear, [`${s.tag}n@1`])
    await db.class.update({ where: { id: s.c.id }, data: { nextClassId: next.id } })
    return next
  }
  const pass = (s: School, studentId: string) => db.year3Recitation.create({
    data: { id: randomUUID(), studentId, result: 'PASSED', recitedOn: new Date('2026-12-01'), recordedById: s.admin, createdAt: new Date() },
  })
  const nothing = { moved: [], finished: 0, waiting: { count: 0, reasons: [] }, staying: 0, undecided: { failed: 0, automaticFailed: 0 }, withInactive: false }

  it('counts who moved, who waits and who needs a decision, like the lists', async () => {
    let next: TestClass
    // Another student, who waits already, is not in the release and so not in its summary
    await releaseYear(1, [20])
    const { s, answer, again } = await releaseYear(2, [20, 20, 20, 0], async (s) => {
      next = await connect(s, 3)
      await pass(s, s.students[0].id)
      await db.user.update({ where: { id: s.students[2].id }, data: { deactivatedAt: new Date() } })
    })
    expect(answer).toEqual({ success: true, data: { released: 4, year: {
      moved: [{ class: expect.objectContaining({ id: next!.id, name: next!.name, studyYear: 3 }), count: 1 }], finished: 0,
      waiting: { count: 2, reasons: [{ reason: 'recitation', count: 2 }, { reason: 'inactive', count: 1 }] },
      staying: 0, undecided: { failed: 1, automaticFailed: 0 }, withInactive: true,
    } } })
    expect(findSecrets(answer)).toEqual([])
    // Only numbers and classes, no student
    for (const { id } of s.students) {
      expect(JSON.stringify(answer)).not.toContain(id)
      expect(JSON.stringify(answer)).not.toContain(await nameOf(id))
    }
    const waiting = (await getWaitingPage({ inactive: '1' })).students.map((x) => x.studentId)
    expect(s.students.map((x) => waiting.includes(x.id))).toEqual([false, true, true, false])
    // Later: the page of the last release has the same numbers, only for admin
    const later = await textOf(LastReleasePage)
    expect(later).toContain(formatDateTime((await db.gradeRelease.findFirstOrThrow({ where: { enrollmentId: s.students[0].e[LAST] } })).releasedAt))
    for (const text of [
      fillText(texts.movedUp, { count: 1 }), next!.name, fillText(texts.waitForClass, { count: 2 }), fillText(texts.waitForDecision, { count: 1 }),
      '/admin/waiting?inactive=1', '/admin/grades/decisions',
    ]) expect(later).toContain(text)
    expect(later).not.toContain(fillText(texts.waitForClass, { count: 3 }))
    // The same request again releases nobody, so there is nothing to tell
    expect(await again()).toEqual({ success: true, data: { released: 0, year: null } })
  })

  it('counts study year 4, and a student whom admin kept before', async () => {
    const last = await releaseYear(4, [20])
    expect(last.answer).toMatchObject({ data: { year: { ...nothing, finished: 1 } } })
    const kept = await releaseYear(1, [0], (s) => saved(insist((confirmed) =>
      recordYearResult(asAdmin(s.admin, new Date()), { memberships: [{ id: s.students[0].membershipId }], result: 'STAYED', confirmed })
    )).then(() => {}))
    expect(kept.answer).toMatchObject({ data: { year: { ...nothing, staying: 1 } } })
  })

  it('is missing while the year goes on, and a failure of it leaves the release a success', async () => {
    const { s } = await school()
    await logIn(s.admin)
    const { answer } = await releaseYear(1, [20], async (x) => {
      // Another subject of this year has no grades yet
      const other = await klass(x.yearId, 1, [`${x.tag}c@2`])
      await member(x.students[0].id, other, other.all, '2026-09-01', { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    })
    expect(answer).toEqual({ success: true, data: { released: 1, year: null } })
    expect(await textOf(LastReleasePage)).toContain(texts.noYearEnded)

    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(yearOutcome).mockRejectedValueOnce(new Error('no connection'))
    const failed = await releaseYear(1, [20])
    expect(failed.answer).toEqual({ success: true, data: { released: 1, year: null } })
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
    expect(await db.gradeRelease.count({ where: { enrollmentId: failed.s.students[0].e[LAST], endedAt: null } })).toBe(1)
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
