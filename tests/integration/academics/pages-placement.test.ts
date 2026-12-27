import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { placeStudentAction } from '@/app/actions/student-record'
import PlacementPage from '@/app/admin/students/[id]/place/page'
import { classText } from '@/components/academics/ClassName'
import { getPlacementPage } from '@/lib/academics'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { countingOf, fingerprints, klass, member, membershipsOf, user, year, type TestClass } from './world'

const texts = messages.academics
const run = (id: string, query: Record<string, string> = {}) => () =>
  PlacementPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })

beforeEach(clearCookies)

let old: TestClass
let next: TestClass
let same: TestClass
let repeatClass: TestClass
let [passed, stayed, current] = ['', '', '']
const memberships: Record<string, string> = {}

async function finished(name: string, result: 'PASSED' | 'STAYED') {
  const id = await user('STUDENT', name)
  const { id: membershipId } = await member(id, old, old.all, '2024-09-01')
  const action = await db.studentAction.create({ data: { studentId: id, createdAt: new Date() } })
  await db.classMembership.update({
    where: { id: membershipId },
    data: { result, resultAt: new Date(), resultActionId: action.id },
  })
  memberships[id] = membershipId
  return id
}

beforeAll(async () => {
  old = await klass(await year(2024), 1, ['فقه@1', 'نحو@2'])
  const later = await year(2040)
  next = await klass(later, 2, ['عقيدة@1', 'سيرة@2'])
  same = await klass(later, 1, ['فقه@1', 'حديث@2'])
  repeatClass = await klass(later, 1, ['نحو@2'])
  await db.class.update({ where: { id: old.id }, data: { nextClassId: next.id } })
  passed = await finished('ناجح', 'PASSED')
  stayed = await finished('معيد', 'STAYED')
  current = await user('STUDENT', 'حالي')
  await member(current, next, next.all, '2024-09-01')
})

const waitingOf = async (id: string, query = {}) => (await getPlacementPage(id, query))!.waiting!

describe('the placement page', () => {
  itIsOnlyForAdmins(
    () => run(passed)(),
    async () => expect(await membershipsOf(passed)).toHaveLength(1)
  )

  it.each(['TEACHER', 'STUDENT'] as const)('does not let a %s place a student', async (role) => {
    await logInAs(role)
    const input = { membershipId: memberships[passed], classId: next.id, offeringIds: [], singles: [], confirmed: [] }
    expect(await placeStudentAction(input)).toEqual({ success: false, error: 'auth.actionForbidden' })
    expect(await membershipsOf(passed)).toHaveLength(1)
  })

  it('shows the fitting classes first, with the next class chosen only for a passed student', async () => {
    const forPassed = await waitingOf(passed)
    expect(forPassed.classes[0].id).toBe(next.id)
    expect(forPassed.classId).toBe(next.id)
    const forStayed = await waitingOf(stayed)
    expect(forStayed.classes.slice(0, 2).map((c) => c.id).sort()).toEqual([same.id, repeatClass.id].sort())
    expect([forStayed.classId, forStayed.plan, forStayed.noFittingClass]).toEqual(['', null, false])
  })

  it('counts a next class that does not fit any more as not set', async () => {
    await db.class.update({ where: { id: old.id }, data: { nextClassId: same.id } })
    expect((await waitingOf(passed)).classId).toBe('')
    await db.class.update({ where: { id: old.id }, data: { nextClassId: next.id } })
  })

  it('shows new subjects, earlier subjects and where to repeat them', async () => {
    const { plan } = await waitingOf(stayed, { class: same.id })
    expect(plan!.subjects.map((s) => [s.subject, s.semester])).toEqual([['حديث', 'SECOND']])
    expect(plan!.taken.map((s) => [s.subject, s.options.map((o) => o.classId)])).toEqual([
      ['فقه', [same.id]],
      ['نحو', [repeatClass.id]],
    ])
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run(stayed, { class: same.id })())
    for (const text of [old.name, texts.new.takenSubjects, texts.new.noRepeat, 'حديث']) expect(html).toContain(text)
    // The class of a repeat has its study year and academic year too (4.6)
    for (const c of [same, repeatClass]) {
      const label = classText({ id: c.id, name: c.name, studyYear: 1, year: { id: '', name: '2040-2041' } })
      expect(html).toContain(texts.new.repeatWith.replace('{name}', label))
    }
    expect(html).not.toContain('countedYearSource')
    expect(findSecrets(html)).toEqual([])
  })

  it('places the student with a new subject and a repeat with another class', async () => {
    await logInAs('ADMIN')
    const input = {
      membershipId: memberships[stayed],
      classId: same.id,
      offeringIds: [same.o['حديث@2']],
      singles: [{ classId: repeatClass.id, offeringId: repeatClass.o['نحو@2'] }],
    }
    const first = await placeStudentAction({ ...input, confirmed: [] })
    const answer = first.success ? first : await placeStudentAction({ ...input, confirmed: fingerprints(first) })
    expect(answer).toMatchObject({ success: true })
    expect((await countingOf(stayed)).join()).toContain(`${repeatClass.name} نحو@2 y1:REPEAT`)
    expect((await getPlacementPage(stayed, {}))!.waiting).toBeNull()
    await logInAs('ADMIN')
    expect(renderToStaticMarkup(await run(stayed)())).toContain(texts.new.notWaiting)
  })

  it('does not treat a student without a result as waiting', async () => {
    expect((await getPlacementPage(current, {}))!.waiting).toBeNull()
  })

  it('says so when no class fits', async () => {
    const late = await klass(await year(2050), 3, ['فقه@1'])
    const id = await user('STUDENT', 'أخير')
    const { id: membershipId } = await member(id, late, late.all, '2024-09-01')
    const action = await db.studentAction.create({ data: { studentId: id, createdAt: new Date() } })
    await db.classMembership.update({
      where: { id: membershipId },
      data: { result: 'STAYED', resultAt: new Date(), resultActionId: action.id },
    })
    await logInAs('ADMIN')
    expect(renderToStaticMarkup(await run(id)())).toContain(texts.note.noFittingClass)
  })

  it('shows "not found" for another ID', async () => {
    await logInAs('ADMIN')
    await expect(run('x')()).rejects.toMatchObject({ digest: expect.stringContaining('404') })
  })
})
