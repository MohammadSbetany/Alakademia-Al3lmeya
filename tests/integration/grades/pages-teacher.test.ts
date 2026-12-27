import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TeacherOfferingPage from '@/app/teacher/offerings/[id]/page'
import { db } from '@/lib/db'
import { ACTIVITIES } from '@/lib/grades'
import { recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { fillText, messages } from '@/lib/i18n'
import { saved, unchanged } from '../academics/world'
import { logIn } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { asAdmin, enter, fill, gradeSchool, NOW, release, sit, transfer, type School } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => '/teacher/offerings',
}))

const texts = messages.grades
const recitation = messages.semesterRecitation
const A = 'a@1'
/** As the page is read: without the tags */
const open = async (s: School) => {
  await logIn(s.teacher)
  const html = await unchanged(async () => renderToStaticMarkup(
    await TeacherOfferingPage({ params: Promise.resolve({ id: s.c.o[A] }), searchParams: Promise.resolve({}) })
  ))
  expect(findSecrets(html)).toEqual([])
  return { html, text: html.replace(/<[^>]+>/g, '') }
}
const outOf = (grade: string, max: string) => fillText(texts.outOf, { grade, max })

beforeEach(() => {
  clearCookies()
  // The pages take the time of the computer
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  return () => vi.useRealTimers()
})

describe('the grades on the offering page of the teacher', () => {
  it('shows the parts and the partial grade, then the released grade and the recitation (13.1)', async () => {
    const s = await gradeSchool(1)
    const [student] = s.students
    await fill(s, student, A, 10, 20, '15')
    let { text } = await open(s)
    expect(text).toContain(fillText(texts.partial, { sum: '75', total: '100' }))
    for (const part of [outOf('20', '40'), outOf('40', '40'), outOf('15', '20')]) expect(text).toContain(part)
    expect(text).toContain(`${recitation.title}: ${recitation.none}`)
    expect(text).not.toContain(texts.released)

    await release(s, student.e[A])
    await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 1, semester: 'FIRST', seen: [], numbers: [1, 2] }))
    await saved(recordRecitations(asAdmin(s.admin), {
      classId: s.c.id, semester: 'FIRST', recitedOn: '2027-01-01', hizb: [1, 2], results: [{ studentId: student.id, result: 'PASSED' }],
    }))
    ;({ text } = await open(s))
    expect(text).toContain(`${texts.subjectGrade}: 75`)
    expect(text).toContain(texts.released)
    expect(text).toContain(texts.passed)
    expect(text).toContain(fillText(recitation.result, { numbers: `1${messages.ui.listSeparator}2`, result: recitation.PASSED }))
    // Never who entered or changed something (13.3)
    for (const id of [s.admin, s.teacher]) {
      expect(text).not.toContain((await db.user.findUniqueOrThrow({ where: { id } })).fullName)
    }
  })

  it('shows no exam grade before the results are released, and no admin grade of that exam (13.2)', async () => {
    const s = await gradeSchool(1)
    const [student] = s.students
    await sit(student.id, s.exams[A].midterm, 20)
    await enter(s, student.e[A], s.exams[A].final, '37')
    await enter(s, student.e[A], ACTIVITIES, '15')
    vi.setSystemTime(new Date('2026-10-01T00:00:00Z'))
    const { text } = await open(s)
    expect(text).toContain(fillText(texts.partial, { sum: '15', total: '20' }))
    expect(text).toContain(outOf('15', '20'))
    for (const hidden of [outOf('40', '40'), outOf('37', '40')]) expect(text).not.toContain(hidden)
    expect(text.split(texts.noGrade)).toHaveLength(3)
  })

  it('says only that a grade was moved, without the old class (8.5)', async () => {
    const old = await gradeSchool(1)
    const next = await gradeSchool(0, [A], { tag: old.tag })
    await fill(old, old.students[0], A, 20, 20, '18')
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
    await transfer(old, old.students[0], next, '2026-12-01')
    const { text } = await open(next)
    expect(text).toContain(texts.moved)
    expect(text).toContain(outOf('18', '20'))
    expect(text).not.toContain(old.c.name)
  })

  it('is closed to the teacher of another offering (14.3)', async () => {
    const s = await gradeSchool(1)
    const other = await gradeSchool(1)
    await logIn(other.teacher)
    expect(await redirectOf(() => TeacherOfferingPage({ params: Promise.resolve({ id: s.c.o[A] }), searchParams: Promise.resolve({}) }))).toBe('/403')
  })
})
