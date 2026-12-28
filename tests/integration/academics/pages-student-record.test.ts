import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { undoMembershipAction } from '@/app/actions/class-students'
import { cancelRecitationAction, changeRecitationAction, recordRecitationAction } from '@/app/actions/recitations'
import { changeCountedYearAction, undoEnrollmentAction } from '@/app/actions/student-record'
import StudentRecordPage from '@/app/admin/students/[id]/page'
import { endMembership, getStudentRecord } from '@/lib/academics'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, passed, saved, user, year, type TestClass } from './world'

const texts = messages.academics
const run = (id: string) => () => StudentRecordPage({ params: Promise.resolve({ id }) })

beforeEach(clearCookies)

let student: string
let first: TestClass
let left: TestClass
let mistake: TestClass

beforeAll(async () => {
  left = await klass(await year(2022), 1, [])
  mistake = await klass(await year(2023), 1, [])
  first = await klass(await year(2024), 1, ['فقه@1', 'نحو@1'])
  const second = await klass(await year(2025), 2, ['فقه@1'])
  student = await user('STUDENT', 'طالبة السجل')
  const admin = await user('ADMIN', 'مديرة')

  const gone = await member(student, left, [], '2022-09-01')
  await saved(
    endMembership(
      { actor: { id: admin, role: 'ADMIN' }, ipAddress: null, clock: () => new Date('2023-03-01T10:00:00Z') },
      { membershipId: gone.id, kind: 'LEFT', reason: 'سبب مكتوب', endedOn: '2023-02-01' }
    )
  )
  const wrong = await member(student, mistake, [], '2023-09-01', { leftOn: '2023-10-01' })
  const action = await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })
  await db.classMembership.update({ where: { id: wrong.id }, data: { mistakeActionId: action.id } })
  // Takes only one of the two subjects, so the other is left out
  await passed(student, (await member(student, first, [first.o['فقه@1']], '2024-09-01')).id)
  await member(student, second, [second.o['فقه@1']], '2025-09-01')
})

describe('the academic record', () => {
  itIsOnlyForAdmins(() => run(student)())

  it('has every membership with its history, the newest first', async () => {
    const record = (await getStudentRecord(student))!
    expect(record.memberships.map((m) => [m.class.name, m.controls.status])).toEqual([
      [expect.any(String), 'CURRENT'],
      [first.name, 'PASSED'],
      [mistake.name, 'MISTAKE'],
      [left.name, 'LEFT'],
    ])
    expect(record.memberships[3].history).toEqual([
      { kind: 'LEFT', day: '2023-02-01', by: expect.stringContaining('مديرة'), reason: 'سبب مكتوب' },
    ])
    expect(record.memberships[2].history).toMatchObject([{ kind: 'LEFT' }, { kind: 'MISTAKE', by: null }])
    // فقه was completed the year before, so this one is a repeat
    expect(record.memberships[0].enrollments[0]).toMatchObject({ earlier: [first.name], canUndo: false })
    expect(findSecrets(record)).toEqual([])
  })

  it('shows it with the left-out subjects and no full ID number', async () => {
    expect((await getStudentRecord(student))!.leftOut).toMatchObject([{ subject: 'نحو', studyYear: 1 }])
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run(student)())
    for (const text of [
      texts.leftOut, texts.pages.yearIncomplete.replace('{studyYear}', texts.studyYear[1]),
      texts.repeat, texts.endKind.MISTAKE, 'نحو',
    ]) {
      expect(html).toContain(text)
    }
  })

  it('shows the current class, and closes each earlier one with its name, year and result', async () => {
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run(student)())
    const record = (await getStudentRecord(student))!
    expect(record.memberships.map((m) => m.open)).toEqual([true, false, false, false])
    const classes = html.split('<article').slice(1).map((part) => ({
      open: /<details[^>]* open=""/.test(part.split('<summary')[0]), summary: part.slice(0, part.indexOf('</summary>')), part,
    }))
    expect(classes.map(({ open }) => open)).toEqual([true, false, false, false])
    record.memberships.forEach((m, i) => {
      for (const text of [m.class.name, m.class.year.name, texts.status[m.controls.status]]) expect(classes[i].summary).toContain(text)
      // The place that the way back from a page about this subject opens
      for (const e of m.enrollments) expect(classes[i].part).toContain(`id="subject-${e.id}"`)
    })
  })

  it('shows the latest class when none is current', async () => {
    const before = await klass(await year(2030), 1, [])
    const latest = await klass(await year(2031), 2, [])
    const other = await user('STUDENT')
    await passed(other, (await member(other, before, [], '2030-09-01')).id)
    await member(other, latest, [], '2031-09-01', { leftOn: '2031-10-01' })
    expect((await getStudentRecord(other))!.memberships.map((m) => [m.class.name, m.open])).toEqual([[latest.name, true], [before.name, false]])
  })

  it('explains the result of single subjects, but not beside a main class (8.11)', async () => {
    const room = await klass(await year(2028), 1, ['سيرة@1'])
    const single = await user('STUDENT')
    await member(single, room, room.all, '2028-09-01', { kind: 'SUBJECT_ONLY' })
    await logInAs('ADMIN')
    expect(renderToStaticMarkup(await run(single)())).toContain(texts.note.subjectOnlyResult)
    expect(renderToStaticMarkup(await run(student)())).not.toContain(texts.note.subjectOnlyResult)
  })

  it('tells admin about the student, not in the words for the student, when there is no class yet', async () => {
    const fresh = await user('STUDENT')
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run(fresh)())
    expect(html).toContain(texts.note.studentNoClasses)
    expect(html).not.toContain(texts.note.noClasses)
  })

  it.each(['x', '00000000-0000-4000-8000-000000000000', 'teacher'])('shows "not found" for %s', async (id) => {
    const asked = id === 'teacher' ? await user('TEACHER') : id
    await logInAs('ADMIN')
    await expect(run(asked)()).rejects.toMatchObject({ digest: expect.stringContaining('404') })
  })
})

describe('the undo from an old page', () => {
  it('is refused when the action is not the one that the page showed', async () => {
    const other = await user('STUDENT')
    const room = await klass(await year(2026), 1, ['فقه@1'])
    const added = await member(other, room, [room.o['فقه@1']], '2026-09-01', { leftOn: '2026-10-01' })
    await logInAs('ADMIN')
    const stale = { success: false, error: 'academics.staleData' }
    const undoes = '00000000-0000-4000-8000-000000000000'
    expect(await undoMembershipAction({ membershipId: added.id, undoes, confirmed: [] })).toEqual(stale)
    const enrollmentId = added.enrollments[room.o['فقه@1']]
    await db.classMembership.update({ where: { id: added.id }, data: { endedOn: null, endKind: null, endActionId: null } })
    expect(await undoEnrollmentAction({ enrollmentId, undoes, confirmed: [] })).toEqual(stale)
    expect(await db.enrollment.count({ where: { id: enrollmentId, endedOn: null } })).toBe(0)
  })
})

describe('the counted year from an old page', () => {
  it('does not write over a newer choice', async () => {
    const other = await user('STUDENT')
    const room = await klass(await year(2027), 2, ['فقه@1'])
    const added = await member(other, room, [room.o['فقه@1']], '2027-09-01')
    const enrollmentId = added.enrollments[room.o['فقه@1']]
    await db.enrollment.update({ where: { id: enrollmentId }, data: { countedStudyYear: 4 } })
    await logInAs('ADMIN')
    const result = await changeCountedYearAction({ enrollmentId, countedStudyYear: 1, was: 2, confirmed: [] })
    expect(result).toEqual({ success: false, error: 'academics.staleData' })
    expect((await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } })).countedStudyYear).toBe(4)
  })
})

describe('the recitation in the record', () => {
  it('shows every entry with who entered it, the old values and the cancelled ones', async () => {
    const other = await user('STUDENT')
    const admin = await logInAs('ADMIN')
    const [older, newer] = [crypto.randomUUID(), crypto.randomUUID()]
    await saved(recordRecitationAction({ id: older, studentId: other, result: 'NOT_PASSED', recitedOn: '2025-01-10' }))
    await saved(recordRecitationAction({ id: newer, studentId: other, result: 'PASSED', recitedOn: '2025-02-10' }))
    await saved(
      changeRecitationAction({
        id: older, result: 'NOT_PASSED', recitedOn: '2025-01-11', shown: { result: 'NOT_PASSED', recitedOn: '2025-01-10' },
      })
    )
    await saved(cancelRecitationAction({ id: newer }))

    const { recitations } = (await getStudentRecord(other))!
    expect(recitations.map((r) => [r.id, r.cancelled, r.inUse, r.by])).toEqual([
      [newer, true, false, admin.fullName],
      [older, false, true, admin.fullName],
    ])
    expect(recitations[1].changes).toMatchObject([
      { result: 'NOT_PASSED', recitedOn: '2025-01-10', cancelled: false, by: admin.fullName },
    ])
    const html = renderToStaticMarkup(await run(other)())
    expect(html).toContain(texts.recitation.title)
    expect(html).toContain(texts.pages.entryCancelled)
  })
})
