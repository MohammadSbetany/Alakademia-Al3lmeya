import { randomUUID } from 'node:crypto'
import { it } from 'vitest'
import * as academics from '@/lib/academics'
import * as placing from '@/lib/academics/placing'
import type { ChangeContext } from '@/lib/academics'
import { createAccount, deactivateAccount, editAccount, reactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { ACTIVITIES, pendingResults } from '@/lib/grades'
import { saveActivities } from '@/lib/grades/activities'
import { tryAgain } from '@/lib/grades/automatic'
import {
  changePassMark, changePercentages, decideResult, endRelease, fillWithZero, releaseGrades, saveAdminGrade,
} from '@/lib/grades/operations'
import { changeSemesterRecitation, recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { adminRow, resultKey } from '@/lib/grades/staff-view'
import { closeLectures, createLectures, restoreLecture, saveAttendance, updateLectures } from '@/lib/lectures'
import { at, klass, member, passed, subject as findSubject, user, year, type TestClass } from '../academics/world'
import { asAdmin, enter, factOf, fill, gradeSchool, NOW, release, type School, type Student } from '../grades/world'
import { lecture, mark, record } from '../lectures/world'
import { createUser, newPerson } from '../setup/people'
import { sendTwice, type Row } from './twice'

const STALE = 'academics.staleData'
const DAY = '2030-10-10'
let number = 0
const unique = (text: string) => `${text} ${(number += 1)}`

/** An admin sends the input on this day */
const op = (run: (ctx: ChangeContext, input: never) => Promise<unknown>, ask: () => Promise<object>, again?: string, day = DAY): Row => ({
  again,
  prepare: async () => {
    const [input, ctx] = [await ask(), at(await user('ADMIN'), day)]
    return (confirmed) => run(ctx, { ...input, confirmed } as never)
  },
})

// ---- The academic structure ----

const years = new Map<number, Promise<string>>()
const yearOf = (start: number) => years.get(start) ?? years.set(start, year(start)).get(start)!
const thisYear = () => yearOf(2030)

async function inClass({ leftOn, start = 2030, studyYear = 1 }: { leftOn?: string; start?: number; studyYear?: number } = {}) {
  const c = await klass(await yearOf(start), studyYear, ['فقه@1', 'حديث@2'])
  const s = await user('STUDENT')
  const { id, enrollments } = await member(s, c, c.all, `${start}-09-01`, { leftOn })
  const { endActionId } = await db.classMembership.findUniqueOrThrow({ where: { id } })
  return { c, s, id, fiqh: enrollments[c.o['فقه@1']], undoes: endActionId }
}
const waiting = async () => {
  const one = await inClass({ start: 2029 })
  await passed(one.s, one.id)
  return one.id
}
const room = async (...names: string[]): Promise<TestClass> => klass(await thisYear(), 1, names)
const datesIn = (start: number) => ({
  startDate: `${start}-09-01`, endDate: `${start + 1}-06-30`, semester1Start: `${start}-09-01`,
  semester1End: `${start + 1}-01-15`, semester2Start: `${start + 1}-02-01`, semester2End: `${start + 1}-06-30`,
})
const entry = async (result: 'PASSED' | 'NOT_PASSED') => (await db.year3Recitation.create({
  data: {
    id: randomUUID(), studentId: (await inClass()).s, result, recitedOn: new Date('2030-10-09'), recordedById: await user('ADMIN'),
    createdAt: new Date('2030-10-09'),
  },
})).id

const STRUCTURE: Record<string, Row> = {
  createAcademicYear: op(academics.createAcademicYear, async () => datesIn(2060 + (number += 2)), 'academics.yearsOverlap'),
  updateAcademicYear: op(academics.updateAcademicYear, async () => {
    const start = 2060 + (number += 2)
    const shown = datesIn(start)
    return { id: await year(start), ...shown, semester1End: `${start + 1}-01-20`, shown }
  }),
  createSubject: op(academics.createSubject, async () => ({ name: unique('مادة') }), 'academics.subjectNameTaken'),
  updateSubject: op(academics.updateSubject, async () => {
    const name = unique('مادة')
    return { id: await findSubject(name), name: unique('اسم'), shown: { name, stopped: false } }
  }),
  createClass: op(academics.createClass, async () =>
    ({ name: unique('جديد'), academicYearId: await thisYear(), studyYear: 1, subjects: [] }), 'academics.classNameTaken'),
  updateClass: op(academics.updateClass, async () => {
    const { c } = await inClass()
    const shown = { name: c.name, academicYearId: await thisYear(), studyYear: 1 }
    return { id: c.id, ...shown, studyYear: 2, shown }
  }),
  addClassSubject: op(academics.addClassSubject, async () => {
    const { c, s } = await inClass()
    return { classId: c.id, semester: 'FIRST', subjectId: await findSubject('نحو'), offeringId: null, studentIds: [s] }
  }, 'academics.subjectAlreadyInClass'),
  removeClassSubject: op(academics.removeClassSubject, async () => {
    const { c } = await inClass()
    return { classSubjectId: (await db.classSubject.findFirstOrThrow({ where: { classId: c.id, semester: 'FIRST' } })).id }
  }, STALE),
  setNextClass: op(placing.setNextClass, async () => {
    const next = await klass(await yearOf(2031), 2, [])
    return { id: (await room()).id, nextClassId: next.id, shown: null }
  }),
  assignTeacher: op(academics.assignTeacher, async () =>
    ({ offeringId: (await room('فقه@1')).all[0], teacherId: await user('TEACHER'), startedOn: DAY }), 'academics.teacherAlreadyAssigned'),
  endAssignment: op(academics.endAssignment, async () => {
    const teacherId = await user('TEACHER')
    const { id } = await db.teacherAssignment.create({
      data: { offeringId: (await room('فقه@1')).all[0], teacherId, startedById: teacherId, startedOn: new Date('2030-09-01') },
    })
    return { assignmentId: id }
  }, STALE),
  addStudents: op(academics.addStudents, async () => {
    const c = await room('فقه@1')
    return { classId: c.id, studentIds: [await user('STUDENT'), await user('STUDENT')], offeringIds: c.all, startedOn: DAY }
  }, 'academics.alreadyInClass'),
  endMembership: op(academics.endMembership, async () =>
    ({ membershipId: (await inClass()).id, kind: 'REMOVED', reason: 'سبب', endedOn: '2030-10-09' }), STALE),
  markAddedByMistake: op(placing.markAddedByMistake, async () => ({ membershipId: (await inClass()).id }), STALE),
  undoMembership: op(placing.undoMembership, async () => {
    const { id, undoes } = await inClass({ leftOn: '2030-10-09' })
    return { membershipId: id, undoes }
  }, STALE),
  recordYearResult: op(placing.recordYearResult, async () =>
    ({ memberships: [{ id: (await inClass()).id, shown: null }], result: 'PASSED' })),
  withdrawYearResult: op(placing.withdrawYearResult, async () => ({ membershipId: await waiting(), shown: 'PASSED' })),
  recordRecitation: op(placing.recordRecitation, async () =>
    ({ id: randomUUID(), studentId: (await inClass()).s, result: 'NOT_PASSED', recitedOn: '2030-10-09' })),
  changeRecitation: op(placing.changeRecitation, async () => ({
    id: await entry('NOT_PASSED'), result: 'PASSED', recitedOn: '2030-10-08', shown: { result: 'NOT_PASSED', recitedOn: '2030-10-09' },
  })),
  cancelRecitation: op(placing.cancelRecitation, async () => ({ id: await entry('PASSED') }), STALE),
  transferStudent: op(academics.transferStudent, async () => {
    const to = await room('فقه@1')
    return { membershipId: (await inClass()).id, classId: to.id, offeringIds: to.all, date: DAY }
  }, STALE),
  placeStudent: op(academics.placeStudent, async () => {
    const to = await klass(await thisYear(), 2, ['نحو@1'])
    return { membershipId: await waiting(), classId: to.id, offeringIds: to.all, singles: [] }
  }, STALE),
  placeStudents: op(academics.placeStudents, async () =>
    ({ membershipIds: [await waiting(), await waiting()], classId: (await klass(await thisYear(), 2, ['نحو@1'])).id }), STALE),
  enrollInSubject: op(academics.enrollInSubject, async () => {
    const c = await room('فقه@1')
    return { studentId: await user('STUDENT'), classId: c.id, offeringId: c.all[0], countedStudyYear: 1 }
  }, 'academics.alreadyInOffering'),
  endEnrollment: op(academics.endEnrollment, async () =>
    ({ enrollmentId: (await inClass()).fiqh, kind: 'LEFT', reason: 'سبب', endedOn: DAY }), STALE),
  undoEnrollment: op(academics.undoEnrollment, async () => {
    const { fiqh, s } = await inClass()
    const { id } = await db.studentAction.create({ data: { studentId: s, createdAt: new Date() } })
    await db.enrollment.update({ where: { id: fiqh }, data: { endedOn: new Date(DAY), endKind: 'LEFT', endActionId: id } })
    return { enrollmentId: fiqh, undoes: id }
  }, STALE),
  replaceSubject: op(academics.replaceSubject, async () => {
    const c = await room('نحو@1')
    return { enrollmentId: (await inClass()).fiqh, reason: 'سبب', classId: c.id, offeringId: c.all[0], countedStudyYear: 1 }
  }, STALE),
  changeCountedYear: op(academics.changeCountedYear, async () => ({ enrollmentId: (await inClass()).fiqh, countedStudyYear: 2, was: 1 })),
}

// ---- Lectures and attendance ----

const LECTURES: Record<string, Row> = {
  createLectures: op(createLectures, async () =>
    ({ offeringId: (await room('فقه@1')).all[0], lectures: [{ day: DAY, start: '10:00', end: '11:00' }] }), 'lectures.alreadyExists'),
  updateLectures: op(updateLectures, async () => {
    const { offeringId: _, ...l } = await lecture((await room('فقه@1')).all[0], `${DAY} 10:00-11:00`)
    return { lectures: [l], start: '12:00', end: '13:00' }
  }),
  closeLectures: op(closeLectures, async () => {
    const { offeringId: _, ...l } = await lecture((await room('فقه@1')).all[0], `${DAY} 10:00-11:00`)
    return { lectures: [l], status: 'CANCELLED' }
  }),
  restoreLecture: op(restoreLecture, async () => {
    const { offeringId: _, ...l } = await lecture((await room('فقه@1')).all[0], `${DAY} 10:00-11:00`, { status: 'CANCELLED' })
    return { lecture: l }
  }),
  ...Object.fromEntries([false, true].map((known): [string, Row] => [`saveAttendance, ${known ? 'another' : 'the first'} status`, {
    prepare: async () => {
      const { c, s, id, fiqh } = await inClass()
      const l = await lecture(c.o['فقه@1'], `${DAY} 10:00-11:00`)
      if (known) await record(l, s, { membershipId: id, enrollmentId: fiqh }, 'PRESENT')
      const { offeringId: _, status: _status, ...shown } = l
      const ctx = at(await user('ADMIN'), DAY)
      const now = new Date(`${DAY}T12:00:00Z`)
      return (confirmed) => saveAttendance(ctx, now, { lecture: shown, choices: [mark(s, 'ABSENT', known ? 'PRESENT' : null)], confirmed })
    },
  }])),
}

// ---- Grades ----

const A = 'a@1'
/** One student with everything graded: 10 of 20, 20 of 20 and 15 */
const graded = (run: (ctx: ChangeContext, input: never) => Promise<unknown>, ask: (s: School, student: Student) => Promise<object> | object, again?: string): Row => ({
  again,
  prepare: async () => {
    const s = await gradeSchool()
    await fill(s, s.students[0], A, 10, 20, '15')
    const input = await ask(s, s.students[0])
    return (confirmed) => run(asAdmin(s.admin), { ...input, confirmed } as never)
  },
})
const hizbFor = async (s: School) => {
  await db.requiredHizb.upsert({
    where: { studyYear_semester: { studyYear: 1, semester: 'FIRST' } }, update: { numbers: [7] },
    create: { studyYear: 1, semester: 'FIRST', numbers: [7], updatedById: s.admin, updatedAt: NOW },
  })
}
const GRADES: Record<string, Row> = {
  saveActivities: graded(saveActivities, (s, { e }) => ({ offeringId: s.c.o[A], percentage: '20', grades: [{ id: e[A], value: '9', seen: ['15/1'] }] })),
  changePercentages: graded(changePercentages, (s) => {
    const seen = { activities: '20', exams: { [s.exams[A].midterm]: '40', [s.exams[A].final]: '40' } }
    return { offeringId: s.c.o[A], seen, wanted: { ...seen, activities: '10' } }
  }),
  changePassMark: graded(changePassMark, async (s) => {
    const { passMark } = await db.academicYear.findUniqueOrThrow({ where: { id: s.yearId } })
    return { academicYearId: s.yearId, seen: passMark, passMark: String(passMark === 60 ? 61 : 60) }
  }),
  saveAdminGrade: graded(saveAdminGrade, async (s, { e }) => {
    const part = s.exams[A].midterm
    const { entry: seen, result: seenResult } = adminRow(await factOf(e[A])).parts.find((p) => p.key === part)!
    return { enrollmentId: e[A], part, seen, seenResult, value: '12' }
  }),
  decideResult: graded(decideResult, async (s, { e }) => {
    await enter(s, e[A], s.exams[A].midterm, '33')
    const [{ part, result }] = pendingResults(await factOf(e[A]))
    return { enrollmentId: e[A], examId: part.key, use: true, result: resultKey(result) }
  }),
  releaseGrades: graded(releaseGrades, (s, { e }) => ({ offerings: [{ offeringId: s.c.o[A], ready: [e[A]] }] })),
  fillWithZero: graded(fillWithZero, async (s, { e }) => {
    await enter(s, e[A], ACTIVITIES, null)
    return { offeringId: s.c.o[A], missing: { [e[A]]: [ACTIVITIES] } }
  }),
  endRelease: graded(endRelease, async (s, { e }) => { await release(s, e[A]); return { enrollmentIds: [e[A]] } }),
  tryAgain: graded(tryAgain, async (s, { id, e }) => { await release(s, e[A]); return { studentId: id } }),
  setRequiredHizb: graded(setRequiredHizb, async () => {
    const taken = await db.requiredHizb.findMany()
    const all = [1, 2, 3, 4].flatMap((studyYear) => (['FIRST', 'SECOND'] as const).map((semester) => ({ studyYear, semester })))
    return { ...all.findLast((x) => !taken.some((y) => y.studyYear === x.studyYear && y.semester === x.semester)), seen: [], numbers: [3] }
  }),
  recordRecitations: graded(recordRecitations, async (s, { id }) => {
    await hizbFor(s)
    return { classId: s.c.id, semester: 'FIRST', recitedOn: '2026-10-05', hizb: [7], results: [{ studentId: id, result: 'PASSED' }] }
  }),
  changeSemesterRecitation: graded(changeSemesterRecitation, async (s, { id: studentId }) => {
    const { id } = await db.semesterRecitation.create({
      data: {
        studentId, academicYearId: s.yearId, semester: 'FIRST', classId: s.c.id, studyYear: 1, hizbNumbers: [7], result: 'PASSED',
        recitedOn: new Date('2026-10-05'), recordedById: s.admin, createdAt: NOW,
      },
    })
    return { id, seen: { result: 'PASSED', recitedOn: '2026-10-05' }, result: 'NOT_PASSED', recitedOn: '2026-10-05' }
  }),
}

// ---- Accounts ----

const account = (run: (admin: { id: string; ipAddress: null }) => Promise<() => Promise<unknown>>, again?: string): Row => ({
  again, prepare: async () => run({ id: await user('ADMIN'), ipAddress: null }),
})
const ACCOUNTS: Record<string, Row> = {
  createAccount: account(async (admin) => {
    const { phoneNumber, idNumber } = newPerson()
    return () => createAccount(admin, { fullName: 'مستخدم تجريبي', phoneNumber, idNumber, role: 'STUDENT' })
  }, 'account.idNumberTaken'),
  ...Object.fromEntries([false, true].map((newId): [string, Row] => [`editAccount, ${newId ? 'with' : 'without'} an ID number`, account(async (admin) => {
    const { id, fullName, phoneNumber } = await createUser(newPerson())
    const input = { id, fullName: 'اسم جديد', phoneNumber, idNumber: newId ? newPerson().idNumber : '', shownName: fullName, shownPhone: phoneNumber }
    return () => editAccount(admin, input)
  })])),
  deactivateAccount: account(async (admin) => { const { id } = await createUser(newPerson()); return () => deactivateAccount(admin, id) }),
  reactivateAccount: account(async (admin) => {
    const { id } = await createUser(newPerson(), { deactivated: true })
    return () => reactivateAccount(admin, id)
  }),
}

it.each(Object.entries({ ...STRUCTURE, ...LECTURES, ...GRADES, ...ACCOUNTS }))('%s', (_, row) => sendTwice(row), 60_000)
