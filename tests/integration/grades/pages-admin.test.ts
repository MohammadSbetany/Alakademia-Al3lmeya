import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { changePercentagesAction, endReleaseAction, saveAdminGradeAction } from '@/app/actions/grades'
import EnrollmentGradesPage from '@/app/admin/grades/enrollments/[id]/page'
import PercentagesPage from '@/app/admin/offerings/[id]/percentages/page'
import OfferingPage from '@/app/admin/offerings/[id]/page'
import { endMembership, markAddedByMistake } from '@/lib/academics'
import { db } from '@/lib/db'
import { ACTIVITIES } from '@/lib/grades'
import { fillText, messages } from '@/lib/i18n'
import { itIsAnAdminAction } from '../academics/action-checks'
import { at, codes, fingerprints, insist, saved } from '../academics/world'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { enter, fill, gradeSchool, past, release, sit, transfer } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const KEY = 'a@1'
const texts = messages.grades
const NOBODY = '00000000-0000-4000-8000-000000000000'
beforeEach(clearCookies)

const offeringPage = (id: string, query: Record<string, string> = {}) => () =>
  OfferingPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })
const percentagesPage = (id: string) => () => PercentagesPage({ params: Promise.resolve({ id }) })
const enrollmentGrades = (id: string) => () => EnrollmentGradesPage({ params: Promise.resolve({ id }) })
/** Without the marks that only keep a percent sign in its place */
const html = async (page: () => Promise<React.ReactNode>) => renderToStaticMarkup(await page()).replaceAll('\u200e', '')
const NOT_FOUND = { digest: expect.stringContaining('404') }

describe('the offering page of admin', () => {
  itIsOnlyForAdmins(offeringPage(NOBODY))

  it('shows the parts, the grade and the source of each one, also of a student who left (13.4, 5.7)', async () => {
    const s = await gradeSchool(3)
    await past(s)
    const [final, entered, gone] = s.students
    await fill(s, final, KEY, 10, 20, '15')
    await fill(s, gone, KEY, 20, 20, '9')
    await sit(entered.id, s.exams[KEY].midterm, 10)
    await enter(s, entered.e[KEY], s.exams[KEY].final, '31')
    await saved(endMembership(at(s.admin, '2026-12-15'), { membershipId: gone.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2026-12-15' }))
    await release(s, final.e[KEY], new Date())
    await logIn(s.admin)
    const page = await html(offeringPage(s.c.o[KEY]))
    for (const text of [
      texts.source.ADMIN, texts.source.RESULT, texts.passed, texts.released, texts.ended, 'علامة جزئية: 51 من 80 حتى الآن', '>75<',
      messages.semesterRecitation.none, fillText(texts.total, { total: 100 }),
    ]) expect(page).toContain(text)
    for (const { e } of s.students) expect(page).toContain(`/admin/grades/enrollments/${e[KEY]}`)
    expect(page).not.toContain(fillText(texts.totalNot100, { total: 100 }))
    expect(findSecrets(page)).toEqual([])
    expect(page).not.toContain('0599')
  })

  it('shows the old class of a moved grade, and the total until it is 100% (8.5, 2.4, 2.6)', async () => {
    const s = await gradeSchool(1)
    await past(s)
    await sit(s.students[0].id, s.exams[KEY].midterm, 10)
    const to = await gradeSchool(0, [KEY], s)
    await transfer(s, s.students[0], to, '2027-01-12')
    await db.exam.update({ where: { id: to.exams[KEY].final }, data: { percentage: 0 } })
    await logIn(s.admin)
    const page = await html(offeringPage(to.c.o[KEY]))
    expect(page).toContain(fillText(texts.movedFrom, { class: s.c.name }))
    expect(page).toContain(fillText(texts.totalNot100, { total: 60 }))
    expect(page).toContain(texts.notCounted)
  })
})

describe('the percentages', () => {
  itIsOnlyForAdmins(percentagesPage(NOBODY))

  it('have one field for each exam and the activities (2.2)', async () => {
    const s = await gradeSchool(1)
    await db.exam.update({ where: { id: s.exams[KEY].final }, data: { percentage: '33.5' } })
    await logInAs('ADMIN')
    const page = await html(percentagesPage(s.c.o[KEY]))
    expect([...page.matchAll(/value="([^"]*)"/g)].map(([, value]) => value)).toEqual(['40', '33.5', '20'])
    expect(page).toContain(fillText(texts.totalNot100, { total: '93.5' }))
    for (const wrong of ['x', NOBODY]) await expect(html(percentagesPage(wrong))).rejects.toMatchObject(NOT_FOUND)
  })
})

describe('changePercentagesAction', () => {
  const shares = { activities: '20', exams: { [NOBODY]: '40' } }
  itIsAnAdminAction(changePercentagesAction, () => ({ offeringId: NOBODY, seen: shares, wanted: shares, confirmed: [] }), [
    { offeringId: 'x' }, { confirmed: undefined }, { wanted: { ...shares, exams: { x: '40' } } }, { wanted: { ...shares, activities: 20 } },
    { wanted: { ...shares, activities: '1'.repeat(11) } }, { seen: { activities: '20' } },
  ])

  it('sends the old and new grade of each student to admin, and nothing to a teacher (1.3, 14.2)', async () => {
    const s = await gradeSchool(1)
    await past(s)
    await fill(s, s.students[0], KEY, 10, 20, '15')
    await release(s, s.students[0].e[KEY], new Date())
    const { midterm, final } = s.exams[KEY]
    const seen = { activities: '20', exams: { [midterm]: '40', [final]: '40' } }
    const input = { offeringId: s.c.o[KEY], seen, wanted: { activities: '20', exams: { [midterm]: '60', [final]: '20' } }, confirmed: [] as string[] }
    await logIn(s.teacher)
    expect(codes(await changePercentagesAction(input))).toBe('auth.actionForbidden')
    await logIn(s.admin)
    const outcome = await changePercentagesAction(input)
    expect(outcome).toMatchObject({ warnings: [{ warnings: [{ code: 'W49', params: { count: 1, students: [{ old: '75', new: '65' }] } }] }] })
    expect(codes(await changePercentagesAction({ ...input, confirmed: fingerprints(outcome) }))).toBe('saved')
    expect((await db.exam.findUniqueOrThrow({ where: { id: midterm } })).percentage.toString()).toBe('60')
    const wrong = await changePercentagesAction({ ...input, wanted: { ...input.wanted, [ACTIVITIES]: '101' } })
    expect(wrong).toMatchObject({ error: 'grades.percentageInvalid', field: ACTIVITIES })
  })

  it('leads a visitor to the login', async () => {
    expect(await redirectOf(() => changePercentagesAction({}))).toBe('/login')
  })
})

describe('the page of one student in one offering', () => {
  itIsOnlyForAdmins(enrollmentGrades(NOBODY))

  it('shows source, person, time and earlier values, and the exam result behind an admin grade (13.4)', async () => {
    const s = await gradeSchool(1)
    await past(s)
    const [student] = s.students
    const { midterm } = s.exams[KEY]
    await fill(s, student, KEY, 10, 20, '15')
    await enter(s, student.e[KEY], midterm, '31')
    await enter(s, student.e[KEY], midterm, null)
    await enter(s, student.e[KEY], midterm, '37.25')
    await release(s, student.e[KEY], new Date())
    await db.user.update({ where: { id: s.admin }, data: { fullName: 'admin of the grades' } })
    await logIn(s.admin)
    const page = await html(enrollmentGrades(student.e[KEY]))
    const text = page.replace(/<[^>]*>/g, '')
    for (const shown of [
      `${texts.source.ADMIN}: 37.25 من 40`, `${texts.source.RESULT}: 10 من 20`, `37.25 من 40 · ${texts.source.ADMIN}`, `31 من 40 · ${texts.source.ADMIN}`,
      texts.cleared, 'admin of the grades', '20 حزيران 2027', texts.passed, texts.released, texts.endRelease, texts.removeAdminGrade, texts.removeGrade,
    ]) expect(text).toContain(shown)
    expect(findSecrets(page)).toEqual([])
  })

  it('leads to the old enrollment of a moved grade (8.5)', async () => {
    const s = await gradeSchool(1)
    await past(s)
    await sit(s.students[0].id, s.exams[KEY].midterm, 10)
    const to = await gradeSchool(0, [KEY], s)
    const { e } = await transfer(s, s.students[0], to, '2027-01-12')
    await logIn(s.admin)
    const page = await html(enrollmentGrades(e[KEY]))
    expect(page).toContain(`/admin/grades/enrollments/${s.students[0].e[KEY]}`)
    expect(page).toContain(fillText(texts.movedFrom, { class: s.c.name }))
    expect(page).not.toContain(texts.endRelease)
  })

  it('has no form for a part that does not count or an enrollment by mistake, and no page for a wrong ID (3.5)', async () => {
    const s = await gradeSchool(1)
    await past(s)
    await db.exam.update({ where: { id: s.exams[KEY].final }, data: { percentage: 0 } })
    await logIn(s.admin)
    expect((await html(enrollmentGrades(s.students[0].e[KEY]))).split(`>${texts.enterAdminGrade}<`)).toHaveLength(2)
    await saved(insist((confirmed) => markAddedByMistake(at(s.admin, '2026-10-01'), { membershipId: s.students[0].membershipId, confirmed })))
    const mistake = await html(enrollmentGrades(s.students[0].e[KEY]))
    expect(mistake).toContain(messages.academics.status.MISTAKE)
    expect(mistake).not.toContain(texts.enterAdminGrade)
    for (const wrong of ['x', NOBODY]) await expect(html(enrollmentGrades(wrong))).rejects.toMatchObject(NOT_FOUND)
  })
})

describe('saveAdminGradeAction', () => {
  const input = { enrollmentId: NOBODY, part: ACTIVITIES, seen: '0 20', seenResult: null, value: '5', confirmed: [] }
  itIsAnAdminAction(saveAdminGradeAction, () => input, [
    { enrollmentId: 'x' }, { part: 'x' }, { seen: null }, { seen: '1'.repeat(31) }, { seenResult: undefined }, { value: 5 }, { value: '1'.repeat(11) },
    { confirmed: undefined }, { more: 1 },
  ])
})

describe('endReleaseAction', () => {
  itIsAnAdminAction(endReleaseAction, () => ({ enrollmentIds: [NOBODY], confirmed: [] }), [
    { enrollmentIds: [] }, { enrollmentIds: ['x'] }, { enrollmentIds: Array(1001).fill(NOBODY) }, { confirmed: undefined },
  ])
})
