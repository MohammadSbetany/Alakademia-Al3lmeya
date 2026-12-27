import { describe, expect, it } from 'vitest'
import { undoMembership } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { releasePage } from '@/lib/db/queries/grade-pages'
import { fillWithZero } from '@/lib/grades/operations'
import { recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { codes, confirm, entriesOf, insist, saved } from '../academics/world'
import { duringTheWait } from '../setup/locks'
import { asAdmin, asTeacher, factOf, fill, gradeSchool, NOW, parts, release, transfer, undoTransfer } from './world'

// What the second review found: an attack on the pages, the automatic results and their work with the other specs (task 34)

const A = 'a@1'

describe('a transfer after the grades moved', () => {
  async function moved() {
    const first = await gradeSchool(1)
    const second = await gradeSchool(0, [A], first)
    const [student] = first.students
    await fill(first, student, A, 20, 20, '20')
    const now = await transfer(first, student, second, '2027-01-08')
    await release(second, now.e[A])
    expect(await parts(now.e[A])).toBe('MOVED 20/20, MOVED 20/20, MOVED 20/20')
    return { first, second, student, now, admin: asAdmin(first.admin) }
  }

  // The activities went away without a word, the release stayed open, and admin could neither end it nor fill the part with 0
  it('ends the release when the old class was a mistake, with W51 before and an entry', async () => {
    const { first, second, now, student, admin } = await moved()
    const mark = (confirmed: string[]) => markAddedByMistake(admin, { membershipId: student.membershipId, confirmed })
    const { entries } = await entriesOf(() => confirm('W16 W49 W51', mark))

    expect((await factOf(now.e[A])).releasedAt).toBeNull()
    expect(entries).toMatchObject([
      { action: 'class_student_added_by_mistake', details: { membershipId: student.membershipId } },
      { action: 'subject_grade_release_ended', details: { studentId: student.id, enrollmentId: now.e[A] } },
    ])
    const page = await releasePage(db, { ready: false, page: 1 }, NOW)
    const { notReady } = page.offerings.find(({ id }) => id === second.c.o[A])!
    const missing = Object.fromEntries(notReady.map((n) => [n.enrollmentId, n.missing.map(({ key }) => key)]))
    await saved(insist((confirmed) => fillWithZero(asAdmin(first.admin), { offeringId: second.c.o[A], missing, confirmed })))
    await release(second, now.e[A])
    expect((await factOf(now.e[A])).releasedAt).not.toBeNull()
  })

  // The link of the two enrollments was lost for good: the moved grades were gone, and the student counted twice in the subject
  it('applies again when its undo is undone, and can be undone again', async () => {
    const { first, student, now, admin } = await moved()
    const undo = (membershipId: string) => saved(insist((confirmed) => undoMembership(admin, { membershipId, confirmed })))
    const open = async () => (await db.enrollment.findMany({ where: { studentId: student.id, endedOn: null } })).map(({ id }) => id)

    await undoTransfer(first, student, '2027-06-20')
    expect(await open()).toEqual([student.e[A]])
    await undo(now.membershipId)
    expect(await open()).toEqual([now.e[A]])
    expect(await parts(now.e[A])).toBe('MOVED 20/20, MOVED 20/20, MOVED 20/20')
    expect((await factOf(student.e[A])).transferredTo).toBe(true)
    await undo(student.membershipId)
    expect(await open()).toEqual([student.e[A]])
    expect(await parts(student.e[A])).toBe('RESULT 20/20, RESULT 20/20, ACTIVITIES 20/20')
  })
})

// A colleague recorded the same student at the same time, and the request waited for it with its old permission
it('a teacher records no recitation when the assignment ends while the request waits', async () => {
  const s = await gradeSchool(1)
  const [{ id: studentId }] = s.students
  await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 1, semester: 'FIRST', seen: [], numbers: [1] }))
  const answer = await duringTheWait(
    (tx) => tx.semesterRecitation.create({
      data: {
        studentId, academicYearId: s.yearId, semester: 'FIRST', classId: s.c.id, studyYear: 1, hizbNumbers: [1], result: 'PASSED',
        recitedOn: new Date('2027-01-01'), recordedById: s.admin, createdAt: NOW,
      },
    }),
    () => recordRecitations(asTeacher(s.teacher), {
      classId: s.c.id, semester: 'FIRST', recitedOn: '2027-01-02', hizb: [1], results: [{ studentId, result: 'NOT_PASSED' }],
    }),
    () => db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: new Date('2027-06-20'), endedById: s.admin } })
  )
  expect(codes(answer)).toBe('auth.actionForbidden')
  expect(await db.semesterRecitation.count({ where: { studentId } })).toBe(0)
})
