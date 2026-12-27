import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addStudents, endMembership, undoMembership } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { withdrawMakeup } from '@/lib/exams'
import { getMarks, getReadyExam, getReadyResults } from '@/lib/ready-results'
import { at, insist, klass, passed, saved } from '../academics/world'
import {
  asAdmin, enter, gradeSchool, gradeStudent, newMakeup, NOW, release, sit, transfer, undoTransfer, type School,
} from '../grades/world'
import { classOf, namesIn, namesOf, rename, viewOf } from './helpers/read'

const KEY = 'a@1'
/** The results of the midterm are out on 2026-11-11 at 12:00 */
const RELEASED = new Date('2026-11-11T12:00:00Z')
const after = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000)

let s: School
let exam: string
/** Two students, called ألف and باء */
beforeEach(async () => {
  s = await gradeSchool(2)
  exam = s.exams[KEY].midterm
  for (const [i, name] of ['ألف', 'باء'].entries()) await rename(s.students[i].id, name)
})
const names = (now = NOW) => namesOf(exam, s.c.id, now)

describe('who is listed', () => {
  it('has full marks, and an admin grade counts in both directions', async () => {
    const [a, b] = s.students
    expect((await classOf(exam, s.c.id)).message).toBeNull()
    await sit(a.id, exam, 20)
    await sit(b.id, exam, 10)
    expect(await names()).toEqual(['ألف'])
    await enter(s, a.e[KEY], exam, '39.99')
    expect(await names()).toEqual([])
    await enter(s, b.e[KEY], exam, '40')
    expect(await names()).toEqual(['باء'])
    await enter(s, a.e[KEY], exam, null)
    expect(await names()).toEqual(['ألف', 'باء'])
    await db.exam.update({ where: { id: exam }, data: { percentage: 0 } })
    expect(await names()).toEqual(['ألف', 'باء']) // 2.4
  })

  it('needs every point: 5.5 of 5.5 counts, 99.99 of 100 does not', async () => {
    const [a, b] = s.students
    const questions = await db.examQuestion.findMany({ where: { examId: exam }, orderBy: { position: 'asc' } })
    const worth = async (...points: string[]) => {
      for (const [i, { id }] of questions.entries()) await db.examQuestion.update({ where: { id }, data: { points: points[i] } })
    }
    await sit(a.id, exam, 20)
    await sit(b.id, exam, 10) // Only the first question
    await worth('3', '2.5')
    expect(await names()).toEqual(['ألف'])
    await worth('99.99', '0.01')
    expect(await names()).toEqual(['ألف'])
  })

  it('did not leave, was not added by mistake and has an active account. Undone, the name is back', async () => {
    const [a] = s.students
    await sit(a.id, exam, 20)
    const { membershipId } = a
    const undo = () => saved(insist((confirmed) => undoMembership(asAdmin(s.admin), { membershipId, confirmed })))

    const leaves = (endedOn: string) => saved(endMembership(asAdmin(s.admin), { membershipId, kind: 'LEFT', reason: 'سفر', endedOn }))
    await leaves('2026-12-20')
    expect(await names()).toEqual([])
    await undo()
    expect(await names()).toEqual(['ألف'])
    // The semester was over before, so this enrollment is completed and did not end early (2.7)
    await leaves('2027-06-01')
    expect(await names()).toEqual(['ألف'])
    await undo()
    expect(await names()).toEqual(['ألف'])

    await saved(insist((confirmed) => markAddedByMistake(asAdmin(s.admin), { membershipId, confirmed })))
    expect(await names()).toEqual([])
    await undo()
    expect(await names()).toEqual(['ألف'])

    await db.user.update({ where: { id: a.id }, data: { deactivatedAt: NOW } })
    expect(await names()).toEqual([])
    await db.user.update({ where: { id: a.id }, data: { deactivatedAt: null } })
    expect(await names()).toEqual(['ألف'])
  })

  it('stays after the year result (2.7)', async () => {
    const [a] = s.students
    await sit(a.id, exam, 20)
    await passed(a.id, a.membershipId)
    expect(await names()).toEqual(['ألف'])
  })

  it('can take only this subject with the class (2.1)', async () => {
    const single = await gradeStudent(s)
    await db.classMembership.update({ where: { id: single.membershipId }, data: { kind: 'SUBJECT_ONLY' } })
    await rename(single.id, 'جيم')
    await sit(single.id, exam, 20)
    expect(await names()).toEqual(['جيم'])
  })

  it('has the saved name, in the order of the alphabet, and two students with one name are two', async () => {
    const all = [...s.students, await gradeStudent(s), await gradeStudent(s)]
    for (const [i, name] of ['يوسف علي', 'أحمد علي', 'إبراهيم علي', 'أحمد علي'].entries()) {
      await sit(all[i].id, exam, 20)
      await rename(all[i].id, name)
    }
    expect(await names()).toEqual(['إبراهيم علي', 'أحمد علي', 'أحمد علي', 'يوسف علي'])
    await rename(all[0].id, 'آدم علي')
    expect((await names())[0]).toBe('آدم علي')
  })

  it('has no limit: 500 students', async () => {
    const ids = Array.from({ length: 500 }, () => ({ id: randomUUID(), hmac: randomUUID() }))
    await db.user.createMany({
      data: ids.map(({ id, hmac }, i) => ({
        id, fullName: `طالب ${i}`, phoneNumber: '0599000000', idNumberHmac: hmac, idNumberLast4: '0000', role: 'STUDENT' as const,
      })),
    })
    const studentIds = ids.map(({ id }) => id)
    const input = { classId: s.c.id, studentIds, offeringIds: s.c.all, startedOn: '2026-09-01' }
    await saved(insist((confirmed) => addStudents(at(s.admin, '2026-09-02'), { ...input, confirmed })))
    const enrollments = await db.enrollment.findMany({ where: { studentId: { in: studentIds } } })
    await db.enteredGrade.createMany({
      data: enrollments.map(({ id, offeringId }) => ({
        enrollmentId: id, offeringId, examId: exam, number: 1, value: '40', outOf: '40', savedById: s.admin, savedAt: NOW,
      })),
    })
    const { message } = await classOf(exam, s.c.id)
    expect(namesIn(message)).toHaveLength(500)
    expect(message).toContain('\n\u200F500. ')
  })
})

describe('a makeup exam', () => {
  it('that is open hides the name, and the new attempt decides after its end (2.8)', async () => {
    const [a, b] = s.students
    await db.exam.update({ where: { id: exam }, data: { releasedAt: RELEASED } }) // As the operation writes it down
    for (const { id } of [a, b]) await sit(id, exam, 20)
    const start = after(-1)
    const makeup = await newMakeup(s, a.id, exam, start.toISOString(), after(2).toISOString())
    expect([await names(), (await viewOf(exam)).openMakeups]).toEqual([['باء'], 1])
    // Submitted before the end of the makeup exam: still nothing
    await sit(a.id, exam, 10, { id: makeup, at: start })
    expect(await names(after(1))).toEqual(['باء'])
    const later = await viewOf(exam, after(2))
    expect([namesIn(later.classes[0].message), later.openMakeups]).toEqual([['باء'], 0])
    expect(later.classes[0].changedAt).toEqual(after(2))
    // Withdrawn after its end: the first attempt counts again
    await saved(insist((confirmed) => withdrawMakeup(asAdmin(s.admin, after(3)), { makeupId: makeup, confirmed })))
    expect(await names(after(4))).toEqual(['ألف', 'باء'])
    expect((await classOf(exam, s.c.id, after(4))).changedAt).toEqual(after(3))
  })

  it('that is better counts for a final grade only after admin accepted it (2.3)', async () => {
    const [a] = s.students
    await db.exam.update({ where: { id: exam }, data: { releasedAt: RELEASED } })
    await sit(a.id, exam, 10)
    await release(s, a.e[KEY], after(-50))
    const makeup = await newMakeup(s, a.id, exam, after(-10).toISOString(), after(-8).toISOString())
    const second = await sit(a.id, exam, 20, { id: makeup, at: after(-10) })
    expect(await names()).toEqual([])
    const offeringId = s.c.o[KEY]
    await db.examResultDecision.create({
      data: {
        enrollmentId: a.e[KEY], offeringId, examId: exam, number: 2, kind: 'USED', attemptId: second, points: 20, total: 20,
        decidedById: s.admin, decidedAt: after(-1),
      },
    })
    expect(await names()).toEqual(['ألف'])
    expect((await classOf(exam, s.c.id)).changedAt).toEqual(after(-1))
  })
})

describe('a transferred student (2.5)', () => {
  it('is only in the message of the new class of the same offering', async () => {
    const [a] = s.students
    await sit(a.id, exam, 20)
    const key = `${s.tag}a@1`
    const c = await klass(s.yearId, 1, [key], { [key]: s.c.o[KEY] })
    const moved = await transfer(s, a, { ...s, c: { ...c, o: { [KEY]: s.c.o[KEY] } } }, '2026-12-01')
    expect([await names(), await namesOf(exam, c.id)]).toEqual([[], ['ألف']])
    await undoTransfer(s, a, '2026-12-02')
    expect([await names(), moved.e[KEY]]).toEqual([['ألف'], a.e[KEY]])
    expect(await namesOf(exam, c.id)).toEqual([])
  })

  it('is in the message of the exam of another offering, with the moved grade and its changes', async () => {
    const [a] = s.students
    await sit(a.id, exam, 20)
    const to = await gradeSchool(0, [KEY], { tag: s.tag })
    const theirs = to.exams[KEY].midterm
    const moved = await transfer(s, a, to, '2026-12-01')
    expect([await names(), await namesOf(theirs, to.c.id)]).toEqual([[], ['ألف']])

    // 5.4: what changes in the old class
    const changed = async () => (await classOf(theirs, to.c.id)).changedAt
    const correct = (correctedAt: Date) => db.exam.update({ where: { id: exam }, data: { correctedAt } })
    expect(await changed()).toBeNull()
    await correct(new Date('2026-11-11T10:00:00Z')) // Before the release
    expect(await changed()).toBeNull()
    await correct(after(-5))
    expect(await changed()).toEqual(after(-5))
    await enter(s, a.e[KEY], exam, '39')
    expect([await namesOf(theirs, to.c.id), await changed()]).toEqual([[], NOW])
    // An own grade in the new class: the old one does not count any more
    await enter(to, moved.e[KEY], theirs, '40')
    expect(await namesOf(theirs, to.c.id)).toEqual(['ألف'])
  })
})

describe('a grade that moves with a transfer', () => {
  it('stays hidden while the old exam is not released, or has an open makeup exam of the student', async () => {
    const [a] = s.students
    await sit(a.id, exam, 20)
    const to = await gradeSchool(0, [KEY], { tag: s.tag })
    const theirs = to.exams[KEY].midterm
    await transfer(s, a, to, '2026-12-01')
    const listed = () => namesOf(theirs, to.c.id)
    expect(await listed()).toEqual(['ألف'])

    // Somebody else still waits for the decision about a makeup exam, so nobody knows the results of the old exam
    const request = await db.makeupRequest.create({
      data: { examId: exam, studentId: s.students[1].id, reason: 'مرض', createdAt: new Date('2026-11-10T13:00:00Z') },
    })
    expect(await listed()).toEqual([])
    await db.makeupRequest.update({ where: { id: request.id }, data: { decision: 'REJECTED', decidedAt: NOW, decidedById: s.admin } })
    expect(await listed()).toEqual(['ألف'])

    await db.exam.update({ where: { id: exam }, data: { releasedAt: RELEASED } })
    const makeup = await newMakeup(s, a.id, exam, after(-1).toISOString(), after(2).toISOString())
    expect(await listed()).toEqual([])
    await db.examMakeup.update({ where: { id: makeup }, data: { withdrawnAt: NOW } })
    expect(await listed()).toEqual(['ألف'])
    await db.exam.update({ where: { id: exam }, data: { cancelledAt: NOW } })
    expect(await listed()).toEqual([])
  })
})

describe('the notes about changes after the release', () => {
  const changed = async () => (await classOf(exam, s.c.id)).changedAt

  it('need a changed grade of this class after the release (5.4)', async () => {
    const [a] = s.students
    const attemptId = await sit(a.id, exam, 10)
    const save = (number: number, value: string | null, savedAt: Date) => db.enteredGrade.create({
      data: { enrollmentId: a.e[KEY], offeringId: s.c.o[KEY], examId: exam, number, value, outOf: 40, savedById: s.admin, savedAt },
    })
    expect(await changed()).toBeNull()
    await save(1, '30', new Date(RELEASED.getTime() - 1000))
    await save(2, null, RELEASED)
    expect(await changed()).toBeNull()

    // The release of the subject grade writes down the same result
    await release(s, a.e[KEY], after(-9))
    expect(await db.examResultDecision.count({ where: { attemptId } })).toBe(1)
    expect(await changed()).toBeNull()

    await save(3, '40', after(-1))
    expect(await changed()).toEqual(after(-1))
    // The other exam of the same class has no note
    expect((await classOf(s.exams[KEY].final, s.c.id)).changedAt).toBeNull()
  })

  it('come with a correction of the exam: for the file, and for each class with a result (5.4, 5.5)', async () => {
    const key = `${s.tag}a@1`
    const c = await klass(s.yearId, 1, [key], { [key]: s.c.o[KEY] })
    await sit(s.students[0].id, exam, 10)
    const correct = (correctedAt: Date) => db.exam.update({ where: { id: exam }, data: { correctedAt } })
    await correct(new Date(RELEASED.getTime() - 1000))
    expect([(await viewOf(exam)).correctedAt, await changed()]).toEqual([null, null])
    await correct(after(-2))
    expect([(await viewOf(exam)).correctedAt, await changed()]).toEqual([after(-2), after(-2)])
    expect((await classOf(exam, c.id)).changedAt).toBeNull() // Nobody there took the exam
  })
})

describe('the marks (5.3)', () => {
  it('change with everything that the page shows, and not without a change', async () => {
    const [a] = s.students
    await sit(a.id, exam, 20)
    const mark = async () => (await getMarks([exam], null, NOW))[exam]
    let last = await mark()
    expect(await mark()).toBe(last)
    expect((await viewOf(exam)).mark).toBe(last)
    const changes = async (run: () => Promise<unknown>) => {
      await run()
      const next = await mark()
      expect(next).not.toBe(last)
      last = next
    }
    await changes(() => rename(a.id, 'اسم جديد'))
    await changes(() => enter(s, a.e[KEY], exam, '1'))
    // The file has the name of the class, but no name or grade of a student
    let file = (await viewOf(exam)).answersMark
    const fileChanges = async (expected: boolean) => {
      const next = (await viewOf(exam)).answersMark
      expect(next !== file).toBe(expected)
      file = next
    }
    await changes(() => db.class.update({ where: { id: s.c.id }, data: { name: `صف جديد ${s.tag}` } }))
    await fileChanges(true)
    await changes(() => enter(s, a.e[KEY], exam, '40'))
    await changes(() => db.exam.update({ where: { id: exam }, data: { correctedAt: after(-1) } }))
    await fileChanges(false) // Only the note is new
    const question = await db.examQuestion.findFirstOrThrow({ where: { examId: exam } })
    await changes(() => db.examQuestion.update({ where: { id: question.id }, data: { state: 'REMOVED' } }))
    await fileChanges(true)
  })

  it('have only what is ready', async () => {
    const all = [exam, s.exams[KEY].final, s.c.id]
    expect(Object.keys(await getMarks(all, null, NOW)).sort()).toEqual(all.slice(0, 2).sort())
    expect(Object.keys(await getMarks(all, null, RELEASED))).toEqual([exam])
    expect(await getMarks(all, null, new Date(RELEASED.getTime() - 1))).toEqual({})
  })
})

describe('one exam', () => {
  it('says only why there is nothing to show (6.5)', async () => {
    const other = await gradeSchool(0)
    expect(await getReadyExam(exam, undefined, new Date(RELEASED.getTime() - 1))).toBe('NOT_READY')
    expect(await getReadyExam(exam, other.c.id, NOW)).toBe('NOT_FOUND')
    for (const id of ['nonsense', s.c.id, undefined, [exam]]) expect(await getReadyExam(id, undefined, NOW)).toBe('NOT_FOUND')
    expect(await getReadyExam(exam, 'nonsense', NOW)).toBe('NOT_FOUND')
  })

  it('goes away when it is cancelled, and comes back when it is restored (5.6)', async () => {
    const cancel = (cancelledAt: Date | null) => db.exam.update({ where: { id: exam }, data: { cancelledAt } })
    await cancel(NOW)
    expect([await getReadyExam(exam, undefined, NOW), await getMarks([exam], null, NOW)]).toEqual(['NOT_READY', {}])
    await cancel(null)
    expect((await viewOf(exam)).id).toBe(exam)
  })

  it('accepts IDs in capital letters, as the database does', async () => {
    await sit(s.students[0].id, exam, 20)
    const view = await getReadyExam(exam.toUpperCase(), s.c.id.toUpperCase(), NOW)
    if (typeof view === 'string') throw new Error(view)
    expect(view.classes.map((c) => [c.id, namesIn(c.message)])).toEqual([[s.c.id, ['ألف']]])
    expect((await getReadyResults({ class: s.c.id.toUpperCase() }, NOW)).exams).toHaveLength(2)
  })
})

describe('the list', () => {
  it('has filters that work together, and only the message of the chosen class (1.4)', async () => {
    const key = `${s.tag}a@1`
    const other = await klass(s.yearId, 1, [key], { [key]: s.c.o[KEY] })
    const { midterm, final } = s.exams[KEY]
    const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o[KEY] } })
    const found = async (query: object) => (await getReadyResults(query, NOW)).exams.map((x) => [x.id, x.classes.map((c) => c.id)])
    const [mine, both] = [[s.c.id], [s.c.id, other.id]]
    expect((await found({ subject: subjectId })).map(([id, ids]) => [id, [...ids].sort()])).toEqual([[final, both.sort()], [midterm, both]])
    expect(await found({ class: s.c.id })).toEqual([[final, mine], [midterm, mine]])
    expect(await found({ class: s.c.id, subject: subjectId, exam: 'MIDTERM' })).toEqual([[midterm, mine]])
    const elsewhere = await gradeSchool(0)
    expect(await found({ class: elsewhere.c.id, subject: subjectId })).toEqual([])
    // The mark of the list is the one that the page asks for later
    const [listed] = (await getReadyResults({ class: s.c.id }, NOW)).exams
    expect((await getMarks([listed.id], s.c.id, NOW))[listed.id]).toBe(listed.mark)
  })

  it('ignores a wrong filter, and shows the last page for one behind it', async () => {
    const { filter, page } = await getReadyResults({ class: 'x', subject: ['a'], exam: 'DEMO', page: '-3' }, NOW)
    expect([filter, page]).toEqual([{ page: 1 }, 1])
    const last = await getReadyResults({ class: s.c.id, page: '99' }, NOW)
    expect([last.page, last.pages, last.exams.length]).toEqual([1, 1, 2])
  })

  it('has pages of 20 exams, each exam once (1.1)', async () => {
    const seen: string[] = []
    let pages = 1
    for (let page = 1; page <= pages; page++) {
      const list = await getReadyResults({ page: String(page) }, NOW)
      pages = list.pages
      if (page < pages) expect(list.exams).toHaveLength(20)
      seen.push(...list.exams.map((x) => x.id))
    }
    expect(pages).toBeGreaterThan(1)
    expect(new Set(seen).size).toBe(seen.length)
    const all = await db.exam.findMany({ where: { id: { in: seen } }, orderBy: [{ endsAt: 'desc' }, { id: 'asc' }] })
    expect(seen).toEqual(all.map((x) => x.id))
  })

  it('knows an empty filter from no ready exam at all (1.5)', async () => {
    const empty = async (query: object) => (await getReadyResults(query, NOW)).empty
    const nothing = await klass(s.yearId, 1, [])
    expect([await empty({}), await empty({ class: nothing.id })]).toEqual([null, 'FILTER'])
    await db.exam.updateMany({ data: { cancelledAt: NOW } })
    expect([await empty({}), await empty({ class: s.c.id })]).toEqual(['NONE', 'NONE'])
    expect((await getReadyResults({}, NOW)).choices).toEqual({ classes: [], subjects: [] })
  })
})

it('never gives a phone number, an ID number, a grade or a point (3.3)', async () => {
  const [a] = s.students
  await db.user.update({ where: { id: a.id }, data: { phoneNumber: '0598765432', idNumberLast4: '7391', idNumberHmac: 'secret-hmac' } })
  await sit(a.id, exam, 20)
  await enter(s, a.e[KEY], exam, '37.25')
  await enter(s, s.students[1].e[KEY], exam, '40')
  const text = JSON.stringify([await getReadyResults({ class: s.c.id }, NOW), await viewOf(exam)])
  expect(text).toContain('باء')
  for (const secret of ['0598765432', '7391', 'secret-hmac', '37.25', a.id, a.e[KEY], 'points', 'grade', 'ألف']) {
    expect([secret, text.includes(secret)]).toEqual([secret, false])
  }
})
