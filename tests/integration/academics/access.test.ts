import '../setup/next-mocks'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  addClassSubject, addStudents, assignTeacher, classAccess, endAssignment, endEnrollment, endMembership,
  offeringAccess, removeClassSubject, subjectsByClass, taughtOffering, taughtSubjects, teachesStudent,
  transferStudent, year3Result,
} from '@/lib/academics'
import { markAddedByMistake, undoMembership } from '@/lib/academics/placing'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { loadMoves, loadStudents } from '@/lib/db/queries/academic-state'
import { at, insist, klass, member, saved, subject, user, year, type TestClass } from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
/** What the address of a page or a wrong request can have instead of an ID */
const NO_IDS = [NOBODY, 'x', '', "' or 1=1", '\u0000', undefined, null, {}, ['a']] as string[]
const START = '2030-09-01'
const FEBRUARY = '2031-02-10' // Semester 1 ended on January 15
const MAY = '2031-05-20'
const [FIQH, HADITH] = ['فقه@1', 'حديث@2']

let admin: string
let thisYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
})

const NONE = { status: 'NONE' }
const CURRENT = { status: 'CURRENT' }
const FINISHED = { status: 'FINISHED' }
const LEFT = (endedOn: string) => ({ status: 'LEFT', endedOn })

const inClass = async (c: TestClass, offeringIds = c.all) => {
  const s = await user('STUDENT')
  return { s, ...(await member(s, c, offeringIds, START)) }
}
const recordResult = async (studentId: string, id: string, day: string) => {
  const moment = new Date(`${day}T09:00:00Z`)
  const action = await db.studentAction.create({ data: { studentId, createdAt: moment } })
  await db.classMembership.update({ where: { id }, data: { result: 'STAYED', resultAt: moment, resultActionId: action.id } })
}
const leave = (membershipId: string, today: string) =>
  saved(endMembership(at(admin, today), { membershipId, kind: 'LEFT', reason: 'سفر', endedOn: today }))
const mark = (membershipId: string, today: string) =>
  saved(markAddedByMistake(at(admin, today), { membershipId, confirmed: [] }))
const transfer = async (membershipId: string, c: TestClass, today: string) => {
  const input = { membershipId, classId: c.id, offeringIds: [], date: today, singles: [] }
  return (await saved(insist((confirmed) => transferStudent(at(admin, today), { ...input, confirmed })))).membershipId
}
/** The access to the class, and to each of the offerings */
const accessOf = async (s: string, c: TestClass, ...names: string[]) => [
  await classAccess(db, s, c.id),
  ...(await Promise.all(names.map((name) => offeringAccess(db, s, c.o[name])))),
]

describe('classAccess and offeringAccess: the table of 21.7', () => {
  it('current, also when the semester of a subject has ended', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const { s } = await inClass(c, [c.o[FIQH]])
    // The student is in the class, but does not take every subject
    expect(await accessOf(s, c, FIQH, HADITH)).toEqual([CURRENT, CURRENT, NONE])
  })

  it('finished with a result, whatever it is', async () => {
    const c = await klass(thisYear, 1, [FIQH])
    const { s, id } = await inClass(c)
    await recordResult(s, id, MAY)
    expect(await accessOf(s, c, FIQH)).toEqual([FINISHED, FINISHED])
  })

  it('left, with the last day, and also with a later result', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const { s, id } = await inClass(c)
    await leave(id, FEBRUARY)
    // The completed subject ends with the class: nothing new is for this student
    expect(await accessOf(s, c, FIQH, HADITH)).toEqual([LEFT(FEBRUARY), LEFT(FEBRUARY), LEFT(FEBRUARY)])
    await recordResult(s, id, MAY)
    expect(await accessOf(s, c, FIQH, HADITH)).toEqual([LEFT(FEBRUARY), LEFT(FEBRUARY), LEFT(FEBRUARY)])
  })

  it('left for one subject, while the class goes on', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const { s, enrollments } = await inClass(c)
    const input = { enrollmentId: enrollments[c.o[HADITH]], kind: 'REMOVED', reason: 'سبب', endedOn: FEBRUARY } as const
    await saved(insist((confirmed) => endEnrollment(at(admin, FEBRUARY), { ...input, confirmed })))
    expect(await accessOf(s, c, FIQH, HADITH)).toEqual([CURRENT, CURRENT, LEFT(FEBRUARY)])
  })

  it('none for a mistake, and as before after the undo', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const { s, id } = await inClass(c)
    await mark(id, FEBRUARY)
    expect(await accessOf(s, c, FIQH, HADITH)).toEqual([NONE, NONE, NONE])
    await saved(insist((confirmed) => undoMembership(at(admin, FEBRUARY), { membershipId: id, confirmed })))
    expect(await accessOf(s, c, FIQH, HADITH)).toEqual([CURRENT, CURRENT, CURRENT])
  })

  it('a transfer moves a shared subject, and ends the others', async () => {
    const a = await klass(thisYear, 1, [HADITH, 'نحو@2'])
    const b = await klass(thisYear, 1, [HADITH, 'صرف@2'], a.o)
    const { s, id } = await inClass(a)
    const moved = await transfer(id, b, FEBRUARY)
    expect(await accessOf(s, a, HADITH, 'نحو@2')).toEqual([LEFT(FEBRUARY), CURRENT, LEFT(FEBRUARY)])
    expect(await accessOf(s, b, HADITH, 'صرف@2')).toEqual([CURRENT, CURRENT, NONE])

    // The new class was a mistake: the time with the old class still counts, until the day of the transfer
    await mark(moved, '2031-02-20')
    expect(await accessOf(s, a, HADITH, 'نحو@2')).toEqual([LEFT(FEBRUARY), LEFT(FEBRUARY), LEFT(FEBRUARY)])
    expect(await accessOf(s, b, HADITH, 'صرف@2')).toEqual([NONE, LEFT(FEBRUARY), NONE])

    // Both classes were a mistake
    await mark(id, '2031-02-21')
    expect(await accessOf(s, a, HADITH, 'نحو@2')).toEqual([NONE, NONE, NONE])
  })

  it('takes the best of several times in the same class: current, finished, left on the latest day', async () => {
    const c = await klass(thisYear, 1, [HADITH])
    const s = await user('STUDENT')
    await member(s, c, c.all, START, { leftOn: '2030-12-01' })
    await member(s, c, c.all, START, { leftOn: '2030-10-01' })
    expect(await accessOf(s, c, HADITH)).toEqual([LEFT('2030-12-01'), LEFT('2030-12-01')])
    const { id } = await member(s, c, c.all, '2031-01-20')
    expect(await accessOf(s, c, HADITH)).toEqual([CURRENT, CURRENT])
    await recordResult(s, id, MAY)
    expect(await accessOf(s, c, HADITH)).toEqual([FINISHED, FINISHED])
    await mark(id, MAY)
    expect(await accessOf(s, c, HADITH)).toEqual([LEFT('2030-12-01'), LEFT('2030-12-01')])
  })

  it('works for a subject-only membership', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const s = await user('STUDENT')
    await member(s, c, [c.o[HADITH]], START, { kind: 'SUBJECT_ONLY' })
    expect(await accessOf(s, c, FIQH, HADITH)).toEqual([CURRENT, NONE, CURRENT])
  })

  it('none for another student, another class, and an ID that does not exist or is no ID', async () => {
    const [c, other] = [await klass(thisYear, 1, [HADITH]), await klass(thisYear, 1, [HADITH])]
    const [{ s }, stranger] = [await inClass(c), await user('STUDENT')]
    expect(await accessOf(stranger, c, HADITH)).toEqual([NONE, NONE])
    expect(await accessOf(s, other, HADITH)).toEqual([NONE, NONE])
    // The ID of a class is not the ID of an offering
    expect([await classAccess(db, s, c.all[0]), await offeringAccess(db, s, c.id)]).toEqual([NONE, NONE])
    for (const id of NO_IDS) {
      expect([await classAccess(db, s, id), await classAccess(db, id, c.id)]).toEqual([NONE, NONE])
      expect([await offeringAccess(db, s, id), await offeringAccess(db, id, c.all[0])]).toEqual([NONE, NONE])
    }
  })
})

describe('taughtOffering and teachesStudent', () => {
  const assign = async (offeringId: string, teacherId: string) =>
    (await saved(assignTeacher(at(admin, START), { offeringId, teacherId, startedOn: START, confirmed: [] }))).id
  const teaches = async (teacher: string, offeringId: string, s: string) => [
    (await taughtOffering(db, teacher, offeringId))?.id === offeringId,
    await teachesStudent(db, teacher, s),
  ]

  it('needs an open assignment. The end of it takes the access, but not the books', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const { s } = await inClass(c, [c.o[HADITH]])
    const [teacher, colleague] = [await user('TEACHER'), await user('TEACHER')]
    expect(await teaches(teacher, c.o[HADITH], s)).toEqual([false, false])
    const assignmentId = await assign(c.o[HADITH], teacher)
    await assign(c.o[FIQH], colleague)
    expect(await taughtOffering(db, teacher, c.o[HADITH])).toMatchObject({ subject: 'حديث', semester: 'SECOND' })
    expect(await teaches(teacher, c.o[HADITH], s)).toEqual([true, true])
    // Another offering of the same class, which this student does not take
    expect(await teaches(teacher, c.o[FIQH], s)).toEqual([false, true])
    expect(await teaches(colleague, c.o[FIQH], s)).toEqual([true, false])

    // The assignment stays with a deactivated account, which cannot log in
    const acting = { id: admin, ipAddress: null }
    expect(await deactivateAccount(acting, teacher)).toMatchObject({ success: true })
    expect(await reactivateAccount(acting, teacher)).toMatchObject({ success: true })
    expect(await teaches(teacher, c.o[HADITH], s)).toEqual([true, true])

    await saved(endAssignment(at(admin, FEBRUARY), { assignmentId }))
    expect(await teaches(teacher, c.o[HADITH], s)).toEqual([false, false])
    expect(await taughtSubjects(db, teacher)).toEqual([{ subjectId: await subject('حديث'), academicYearId: thisYear }])
    // Assigned again
    await assign(c.o[HADITH], teacher)
    expect(await teaches(teacher, c.o[HADITH], s)).toEqual([true, true])
  })

  it('a completed subject counts for the teacher, one that ended early does not', async () => {
    const [c, teacher] = [await klass(thisYear, 1, [HADITH]), await user('TEACHER')]
    await assign(c.o[HADITH], teacher)
    const [finished, left, mistake] = [await inClass(c), await inClass(c), await inClass(c)]
    await recordResult(finished.s, finished.id, MAY)
    await leave(left.id, FEBRUARY)
    await mark(mistake.id, FEBRUARY)
    const answers = [finished, left, mistake].map(({ s }) => teachesStudent(db, teacher, s))
    expect(await Promise.all(answers)).toEqual([true, false, false])
  })

  it('gives nothing for a student, an admin, an unknown ID and a text that is no ID', async () => {
    const [c, teacher] = [await klass(thisYear, 1, [HADITH]), await user('TEACHER')]
    const { s } = await inClass(c)
    await assign(c.o[HADITH], teacher)
    for (const id of [s, admin, ...NO_IDS]) {
      expect(await taughtOffering(db, id, c.o[HADITH])).toBeNull()
      expect(await teachesStudent(db, id, s)).toBe(false)
    }
    for (const id of [c.id, ...NO_IDS]) {
      expect(await taughtOffering(db, teacher, id)).toBeNull()
      expect(await teachesStudent(db, teacher, id)).toBe(false)
    }
  })
})

describe('subjectsByClass', () => {
  /** For example 'صف 1 فقه', and '(فقه)' for a subject that the student did not take */
  const books = async (s: string) => {
    const state = (await loadStudents(db, [s])).get(s)!
    const names = new Map((await db.subject.findMany()).map(({ id, name }) => [id, name]))
    const classes = new Map((await db.class.findMany()).map(({ id, name }) => [id, name]))
    return subjectsByClass(state, await loadMoves(db, [s]))
      .map((x) => `${classes.get(x.classId)} ${x.enrolled ? names.get(x.subjectId) : `(${names.get(x.subjectId)})`}`)
      .sort()
  }
  const remove = async (c: TestClass, name: string, today: string) => {
    const where = { classId: c.id, offeringId: c.o[name], removedAt: null }
    const { id: classSubjectId } = await db.classSubject.findFirstOrThrow({ where })
    await saved(insist((confirmed) => removeClassSubject(at(admin, today), { classSubjectId, confirmed })))
  }
  const add = async (c: TestClass, name: string, today: string) => {
    const input = { classId: c.id, studentIds: [], semester: 'SECOND' as const, subjectId: await subject(name), offeringId: null }
    await saved(insist((confirmed) => addClassSubject(at(admin, today), { ...input, confirmed })))
  }
  const enter = async (c: TestClass, offeringIds: string[], today: string) => {
    const s = await user('STUDENT')
    const input = { classId: c.id, studentIds: [s], offeringIds, startedOn: today }
    await saved(insist((confirmed) => addStudents(at(admin, today), { ...input, confirmed })))
    const { id } = await db.classMembership.findFirstOrThrow({ where: { studentId: s } })
    return { s, id }
  }

  it('keeps a removed subject, also one that the student did not take', async () => {
    const c = await klass(thisYear, 1, [HADITH, 'نحو@2', 'صرف@2'])
    const { s } = await enter(c, [c.o[HADITH]], START)
    await remove(c, HADITH, FEBRUARY)
    await remove(c, 'نحو@2', FEBRUARY)
    expect(await books(s)).toEqual([`${c.name} حديث`, `${c.name} (نحو)`, `${c.name} (صرف)`].sort())
    // It was gone before this student came
    const { s: later } = await enter(c, [], '2031-02-20')
    expect(await books(later)).toEqual([`${c.name} (صرف)`])
  })

  it('has no subject that came after the result, or after the student left', async () => {
    const c = await klass(thisYear, 1, [HADITH])
    const [finished, left, stays] = [await enter(c, c.all, START), await enter(c, c.all, START), await enter(c, c.all, START)]
    await leave(left.id, '2031-02-05')
    await add(c, 'نحو', FEBRUARY)
    await recordResult(finished.s, finished.id, '2031-03-01')
    await recordResult(left.s, left.id, '2031-05-01') // Later than the next subject, but the student was not there
    await add(c, 'صرف', '2031-04-01')
    expect(await books(finished.s)).toEqual([`${c.name} (نحو)`, `${c.name} حديث`].sort())
    expect(await books(left.s)).toEqual([`${c.name} حديث`])
    expect(await books(stays.s)).toEqual([`${c.name} (نحو)`, `${c.name} (صرف)`, `${c.name} حديث`].sort())
  })

  it('a moved subject belongs to both classes, and a mistake to none', async () => {
    const a = await klass(thisYear, 1, [HADITH])
    const b = await klass(thisYear, 1, [HADITH], a.o)
    const { s, id } = await enter(a, a.all, START)
    const moved = await transfer(id, b, FEBRUARY)
    expect(await books(s)).toEqual([`${a.name} حديث`, `${b.name} حديث`].sort())
    await mark(moved, FEBRUARY)
    expect(await books(s)).toEqual([`${a.name} حديث`])
    await mark(id, FEBRUARY)
    expect(await books(s)).toEqual([])
  })

  it('has only the own subjects of a subject-only membership', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const s = await user('STUDENT')
    await member(s, c, [c.o[HADITH]], START, { kind: 'SUBJECT_ONLY' })
    expect(await books(s)).toEqual([`${c.name} حديث`])
  })
})

it('year3Result: the entry in use, without cancelled ones', async () => {
  const s = await user('STUDENT')
  const entry = (result: 'PASSED' | 'NOT_PASSED', recitedOn: string, createdAt: string, cancelledAt?: Date) =>
    db.year3Recitation.create({
      data: {
        id: crypto.randomUUID(), studentId: s, result, recitedOn: new Date(recitedOn), recordedById: admin,
        createdAt: new Date(createdAt), cancelledAt,
      },
    })
  expect(await year3Result(db, s)).toBeNull()
  await entry('PASSED', '2030-10-01', '2030-12-01')
  await entry('NOT_PASSED', '2030-11-01', '2030-11-01')
  expect(await year3Result(db, s)).toBe('NOT_PASSED') // The later session, not the later entry
  await entry('PASSED', '2030-11-01', '2030-11-02')
  expect(await year3Result(db, s)).toBe('PASSED')
  await entry('NOT_PASSED', '2030-11-05', '2030-11-05', new Date())
  expect(await year3Result(db, s)).toBe('PASSED')
  for (const id of [admin, ...NO_IDS]) expect(await year3Result(db, id)).toBeNull()
})
