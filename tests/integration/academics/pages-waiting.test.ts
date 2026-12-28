import { clearCookies } from '../setup/next-mocks'
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { placeStudentsAction } from '@/app/actions/student-record'
import AdminDashboardPage from '@/app/admin/dashboard/page'
import WaitingPage from '@/app/admin/waiting/page'
import { WaitingCount } from '@/components/academics/WaitingCount'
import { getWaitingCount, getWaitingPage } from '@/lib/academics'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { fingerprints, klass, member, membershipsOf, user, year, type TestClass } from './world'

const texts = messages.academics
const run = (query: Record<string, string> = {}) => () => WaitingPage({ searchParams: Promise.resolve(query) })

beforeEach(clearCookies)

let old: TestClass
let target: TestClass
let [passed, repeating, inactive] = ['', '', '']
const memberships: Record<string, string> = {}

/** A student of the old class with a year result */
async function finished(name: string, result: 'PASSED' | 'STAYED', offeringIds = old.all) {
  const id = await user('STUDENT', name)
  const { id: membershipId } = await member(id, old, offeringIds, '2024-09-01')
  const action = await db.studentAction.create({ data: { studentId: id, createdAt: new Date() } })
  await db.classMembership.update({
    where: { id: membershipId },
    data: { result, resultAt: new Date(), resultActionId: action.id },
  })
  memberships[id] = membershipId
  return id
}

beforeAll(async () => {
  old = await klass(await year(2024), 2, ['فقه@1', 'نحو@2'])
  target = await klass(await year(2040), 3, ['عقيدة@1'])
  passed = await finished('أ ناجح', 'PASSED', [old.o['فقه@1']])
  repeating = await finished('ب معيد', 'STAYED')
  inactive = await finished('ج معطل', 'STAYED')
  await db.user.update({ where: { id: inactive }, data: { deactivatedAt: new Date() } })
})

const idsOf = async (query = {}) => (await getWaitingPage(query)).students.map((s) => s.studentId)

describe('the waiting list', () => {
  itIsOnlyForAdmins(
    () => run()(),
    async () => expect(await membershipsOf(passed)).toHaveLength(1)
  )

  it.each(['TEACHER', 'STUDENT'] as const)('does not let a %s place students', async (role) => {
    await logInAs(role)
    const answer = await placeStudentsAction({ membershipIds: [memberships[passed]], classId: target.id, confirmed: [] })
    expect(answer).toEqual({ success: false, error: 'auth.actionForbidden' })
    expect(await membershipsOf(passed)).toHaveLength(1)
  })

  it('shows the old class, the result, the left-out subjects and all reasons', async () => {
    const { students } = await getWaitingPage({})
    expect(students.find((s) => s.studentId === passed)).toMatchObject({
      result: 'PASSED',
      oldClass: { id: old.id },
      leftOut: [{ subject: 'نحو', studyYear: 2 }],
      reasons: ['recitation', 'nextClass'],
    })
    expect(students.find((s) => s.studentId === repeating)!.reasons).toEqual(['chooseClass'])

    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run()())
    for (const text of [old.name, texts.waiting.recitation, texts.waiting.nextClass, texts.leftOut]) {
      expect(html).toContain(text)
    }
    expect(findSecrets(html)).toEqual([])
    expect(html).not.toContain('0599000000')
  })

  it('shows deactivated students only when admin asks', async () => {
    expect(await idsOf()).toEqual([passed, repeating])
    expect(await idsOf({ inactive: '1' })).toEqual([passed, repeating, inactive])
    const shown = (await getWaitingPage({ inactive: '1' })).students[2]
    expect(shown).toMatchObject({ active: false, reasons: ['inactive'] })
  })

  it('has its number on the dashboard, without deactivated students (18.1)', async () => {
    const count = (n: number) => fillText(texts.new.waitingCount, { count: n })
    expect(await WaitingCount()).toBe(count(2))
    expect(await getWaitingCount()).toBe((await getWaitingPage({})).students.length)
    await logInAs('ADMIN')
    // The number loads in its own Suspense part, so the whole stream is read
    const stream = await renderToReadableStream(await AdminDashboardPage())
    await stream.allReady
    expect(await new Response(stream).text()).toContain(count(2))
  })

  it('places several students, and names those who must be placed alone', async () => {
    await logInAs('ADMIN')
    // Has the subject of the new class already
    const taken = await finished('د أخذها', 'STAYED')
    const { id } = await db.classMembership.findUniqueOrThrow({ where: { id: memberships[taken] } })
    const action = await db.studentAction.create({ data: { studentId: taken, createdAt: new Date() } })
    await db.enrollment.create({
      data: {
        studentId: taken, membershipId: id, offeringId: (await klass(await year(2039), 1, ['عقيدة@1'])).o['عقيدة@1'],
        countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: new Date('2024-09-01'), startActionId: action.id,
      },
    })

    const input = { membershipIds: [memberships[repeating], memberships[taken]], classId: target.id }
    const first = await placeStudentsAction({ ...input, confirmed: [] })
    const answer = await placeStudentsAction({ ...input, confirmed: fingerprints(first) })
    expect(answer).toMatchObject({
      success: true,
      data: { refused: [{ studentId: taken, error: 'academics.needsOwnPlacement' }] },
    })
    expect(await idsOf()).toEqual([passed, taken])
    expect(await membershipsOf(repeating)).toHaveLength(2)
  })

  it('has 20 students on a page', async () => {
    for (let i = 0; i < 20; i += 1) await finished(`ه ${i}`, 'STAYED')
    const first = await getWaitingPage({})
    expect([first.students.length, first.pages]).toEqual([20, 2])
    expect((await getWaitingPage({ page: '2' })).students).toHaveLength(2)
  })
})
