import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { recordYearResultAction, withdrawYearResultAction } from '@/app/actions/class-students'
import ResultsPage from '@/app/admin/classes/[id]/results/page'
import { getAddStudentsPage, getResultsPage, getStudentRecord } from '@/lib/academics'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, user, year, type TestClass } from './world'

const texts = messages.academics
const run = (id: string) => () =>
  ResultsPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })

beforeEach(clearCookies)

let room: TestClass
let other: TestClass
let [first, second, busy] = ['', '', '']
let firstMembership = ''

beforeAll(async () => {
  const now = await year(2024)
  room = await klass(now, 1, ['فقه@1', 'نحو@1'])
  other = await klass(now, 2, ['سيرة@2'])
  first = await user('STUDENT', 'أول')
  second = await user('STUDENT', 'ثان')
  busy = await user('STUDENT', 'صاحب المادة')
  firstMembership = (await member(first, room, room.all, '2024-09-01')).id
  // Takes one subject only, so the other is left out
  await member(second, room, [room.o['فقه@1']], '2024-09-01')
  // A single subject that is still active can get no result yet
  const single = await member(busy, room, [], '2024-09-01', { kind: 'SUBJECT_ONLY' })
  const action = await db.studentAction.create({ data: { studentId: busy, createdAt: new Date() } })
  await db.enrollment.create({
    data: {
      studentId: busy, membershipId: single.id, offeringId: (await klass(await year(2040), 1, ['حديث@1'])).o['حديث@1'],
      countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: new Date('2024-09-01'), startActionId: action.id,
    },
  })
})

const rowsOf = async (query = {}) => (await getResultsPage(room.id, query))!.rows

describe('the results page of a class', () => {
  itIsOnlyForAdmins(() => run(room.id)())

  it('lists who can get a result, with the subjects left out beside the name', async () => {
    const rows = await rowsOf()
    expect(rows.map((row) => row.studentId).sort()).toEqual([first, second].sort())
    expect(rows.find((row) => row.studentId === second)!.leftOut).toEqual([{ subject: 'نحو', studyYear: 1 }])
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run(room.id)())
    expect(html).toContain(texts.leftOut)
    expect(findSecrets(html)).toEqual([])
    expect(html).not.toContain('0599000000')
  })

  it('records one result for several students, changes it and withdraws it', async () => {
    const admin = await logInAs('ADMIN')
    const send = async (result: 'PASSED' | 'STAYED') => {
      const memberships = (await rowsOf()).map((row) => ({ id: row.membershipId, shown: row.record?.result ?? null }))
      const answer = await recordYearResultAction({ memberships, result, confirmed: [] })
      if (answer.success || !('warnings' in answer)) return answer
      return recordYearResultAction({ memberships, result, confirmed: answer.warnings.map((g) => g.fingerprint) })
    }
    expect(await send('PASSED')).toMatchObject({ success: true })
    expect((await rowsOf()).map((row) => [row.record!.result, row.record!.by])).toEqual([
      ['PASSED', admin.fullName],
      ['PASSED', admin.fullName],
    ])
    expect(await send('STAYED')).toMatchObject({ success: true })
    expect((await rowsOf())[0].record!.result).toBe('STAYED')
    // The academic record says it too
    const record = (await getStudentRecord(first))!.memberships[0]
    expect(record.result).toMatchObject({ result: 'STAYED', by: admin.fullName })
    expect(record.controls).toMatchObject({ classId: room.id, canHaveResult: true, hasResult: true })

    const withdrawn = await withdrawYearResultAction({ membershipId: firstMembership, shown: 'STAYED', confirmed: [] })
    expect(withdrawn).toMatchObject({ success: true })
    expect((await rowsOf()).find((row) => row.studentId === first)!.record).toBeNull()
  })

  it('gives the form for new students the class whose results come first (W10)', async () => {
    const found = (await getAddStudentsPage(other.id, {}, 'أول'))!.students
    expect(found.find((s) => s.id === first)!.otherClassId).toBe(room.id)
  })

  it('has no page for an unknown class', async () => {
    await logInAs('ADMIN')
    await expect(run('not-an-id')()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })
})
