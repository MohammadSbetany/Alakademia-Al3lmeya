import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, it } from 'vitest'
import {
  addClassSubject, addStudents, changeCountedYear, endAssignment, endEnrollment, endMembership, placeStudent, removeClassSubject,
  transferStudent, undoEnrollment, updateAcademicYear, updateClass, type Outcome,
} from '@/lib/academics'
import { markAddedByMistake, recordRecitation, recordYearResult, undoMembership, withdrawYearResult } from '@/lib/academics/placing'
import { isOpen, latestMain, openMain } from '@/lib/academics/rules'
import { deactivateAccount, editAccount, reactivateAccount } from '@/lib/accounts'
import { loginWithNumbers } from '@/lib/auth'
import { publishUpload, saveLastPage } from '@/lib/books'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { waitingResults } from '@/lib/db/queries/grade-lists'
import {
  addQuestions, cancelExam, changeMakeup, correctQuestion, giveMakeups, publishExam, removeQuestion, restoreExam, setPoints, unpublishExam,
  updateExam, withdrawMakeup,
} from '@/lib/exams'
import { openAttempt, saveAnswers, startAttempt } from '@/lib/exams/attempts'
import { ACTIVITIES, isReady, pendingResults, samePoints, subjectGrade, type PendingResult } from '@/lib/grades'
import { activitiesField, saveActivities } from '@/lib/grades/activities'
import { tryAgain } from '@/lib/grades/automatic'
import { staffText } from '@/lib/grades/effects'
import { changePassMark, changePercentages, decideResult, endRelease, fillWithZero, releaseGrades, saveAdminGrade } from '@/lib/grades/operations'
import { recordRecitations } from '@/lib/grades/recitations'
import { adminRow, resultKey } from '@/lib/grades/staff-view'
import { closeLectures, restoreLecture, saveAttendance, updateLectures } from '@/lib/lectures'
import { cleanLoginRecords } from '@/lib/operations/cleanup'
import { createPractice } from '@/lib/practice'
import { savePractice } from '@/lib/practice/operations'
import { editQuestion, setHidden } from '@/lib/question-bank'
import { hideImport, importQuestions, prepareImport } from '@/lib/question-import'
import { lines, makeDocx, Q } from '../../unit/question-import/make-docx'
import { codes, fingerprints, klass, saved, user, type TestClass } from '../academics/world'
import { newEdition, readyUpload, versionOf } from '../books/world'
import { as, content, newExam, newQuestions } from '../exams/world'
import { fill, gradeSchool, NOW } from '../grades/world'
import { lecture, mark } from '../lectures/world'
import { newPerson } from '../setup/people'

// All specs at once: admins, a teacher and the students do random things for the same few students at the same moment. Then every rule
// that joins two specs must still be true. More of it: RACE_STEPS=3000 npx vitest run --project integration <this file>

const STEPS = Number(process.env.RACE_STEPS ?? 300)
const PEOPLE = 9
const MINUTE = 60_000
const TODAY = '2027-06-20'

type Run = (confirmed: string[]) => Promise<Outcome<unknown>>
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]

/** Every look at the clock is a millisecond later, so the times say what was first. Some steps let minutes pass */
let time = NOW.getTime()
const clock = () => new Date((time += 1))
const later = (minutes: number) => new Date(time + minutes * MINUTE)

const deadlocks = async () => {
  await sleep(1200) // PostgreSQL counts with a delay
  const [{ n }] = await db.$queryRaw<{ n: number }[]>`
    SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
  return n
}

it(`${STEPS} random changes of all specs by ${PEOPLE} people at the same moment`, async () => {
  const keys = ['a@1', 'b@2']
  const s = await gradeSchool(6, keys)
  for (const student of s.students) for (const key of keys) await fill(s, student, key, pick([0, 10, 20]), pick([10, 20]), '15')
  const sameYear: TestClass = await klass(s.yearId, 1, keys.map((key) => `${s.tag}${key}`))
  const sharing = await klass(s.yearId, 1, keys.map((key) => `${s.tag}${key}`), Object.fromEntries(keys.map((key) => [`${s.tag}${key}`, s.c.o[key]])))
  const { yearId: nextYearId } = await gradeSchool(0, [], { start: 2027 })
  const next = await klass(nextYearId, 2, [`${s.tag}n@1`])
  await db.class.update({ where: { id: s.c.id }, data: { nextClassId: next.id } })
  await db.requiredHizb.create({ data: { studyYear: 1, semester: 'SECOND', numbers: [7], updatedById: s.admin, updatedAt: NOW } })
  const lectures = [await lecture(s.c.o['b@2'], `${TODAY} 10:00-11:00`), await lecture(s.c.o['b@2'], '2027-06-19 10:00-11:00')]
  for (const { subjectId } of await db.offering.findMany({ where: { id: { in: s.c.all } } })) await newQuestions({ subjectId, admin: s.admin }, 6)

  const { subjectId: bookSubject } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o['b@2'] } })
  const edition = await newEdition(bookSubject)
  const draft = await newExam(s.c.o['b@2'], { type: 'DEMO', startsAt: later(10_000), endsAt: later(10_100), durationMinutes: 60 })
  const docx = await makeDocx(lines(Q))
  /** The numbers of the students whom admin has edited */
  const numbers = new Map<string, { phoneNumber: string; idNumber: string }>()

  const admins = [s.admin, ...(await Promise.all([1, 2, 3].map(() => user('ADMIN'))))]
  const admin = () => ({ ...as(pick(admins), 'ADMIN', NOW), clock })
  const boss = () => ({ id: pick(admins), ipAddress: null })
  const teacher = () => ({ ...as(s.teacher, 'TEACHER', NOW), clock })
  const studentIds = s.students.map(({ id }) => id)
  const exams = Object.values(s.exams).flatMap(({ midterm, final }) => [midterm, final])

  const enrollmentIds = async () => (await db.enrollment.findMany({ where: { studentId: { in: studentIds } } })).map(({ id }) => id)
  const factsOf = (ids: string[]) => loadFacts(db, ids, new Date(time))
  const stateOf = async () => { const id = pick(studentIds); return (await loadStudents(db, [id])).get(id)! }
  const attempts = () => db.examAttempt.findMany({ where: { studentId: { in: studentIds }, endKind: null, endsAt: { gt: new Date(time) } } })
  const shares = async (offeringId: string) => {
    const [offering, own] = [await db.offering.findUniqueOrThrow({ where: { id: offeringId } }), await db.exam.findMany({ where: { offeringId, cancelledAt: null } })]
    return { activities: String(offering.activitiesPercentage), exams: Object.fromEntries(own.map((e) => [e.id, String(e.percentage)])) }
  }
  const ending = { kind: 'LEFT', reason: 'x', endedOn: '2027-06-19' } as const

  /** Each prepares a request with what its page showed. Null: there is nothing to do now */
  const operations: Record<string, () => Promise<Run | null | undefined>> = {
    // The students
    'start a makeup exam': async () => {
      const found = await db.examMakeup.findMany({ where: { withdrawnAt: null, endsAt: { gt: new Date(time) } } })
      if (found.length === 0) return null
      const { examId, studentId } = pick(found)
      return () => startAttempt({ ...as(studentId, 'STUDENT', NOW), clock }, { examId, arrivedAt: clock(), intro: [] })
    },
    ...Object.fromEntries(['answer', 'hand in'].map((name) => [name, async () => {
      const running = await attempts()
      if (running.length === 0) return null
      const { id: attemptId, studentId, questionOrder } = pick(running)
      const ctx = { ...as(studentId, 'STUDENT', NOW), clock }
      return async () => {
        const opened = await openAttempt(ctx, { attemptId, arrivedAt: clock() })
        if (!opened.success || opened.data.state !== 'RUNNING') return opened
        const { page, tag } = opened.data
        return saveAnswers(ctx, {
          attemptId, arrivedAt: clock(), page: page!, tag, submit: name === 'hand in',
          choices: questionOrder.map((question, i) => [question, pick([1, 2, 3, 4]), page!, i + 1]),
        })
      }
    }])),
    practice: async () => {
      const studentId = pick(studentIds)
      const ctx = { ...as(studentId, 'STUDENT', NOW), clock }
      const open = await db.practiceExam.findFirst({ where: { studentId, submittedAt: null } })
      if (open) return () => savePractice(ctx, { id: open.id, answers: [[1, 1]], submit: true })
      const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: pick(s.c.all) } })
      return () => createPractice(ctx, 50, { id: randomUUID(), subjectId, count: 5, ends: null })
    },
    // Exams
    'give a makeup exam': async () => {
      const [examId, ids, ctx, startsAt] = [pick(exams), [pick(studentIds), pick(studentIds)], admin(), new Date(time)]
      const endsAt = later(pick([70, 100]))
      return (confirmed) => giveMakeups(ctx, { examId, studentIds: [...new Set(ids)], startsAt, endsAt, confirmed })
    },
    'change a makeup exam': async () => {
      const found = await db.examMakeup.findFirst({ where: { withdrawnAt: null, endsAt: { gt: new Date(time) } }, orderBy: { createdAt: pick(['asc', 'desc']) } })
      const ctx = admin()
      return found && ((confirmed) => changeMakeup(ctx, {
        makeupId: found.id, seen: found, startsAt: found.startsAt, endsAt: new Date(found.endsAt.getTime() + 5 * MINUTE), confirmed,
      }))
    },
    'withdraw a makeup exam': async () => {
      const found = await db.examMakeup.findFirst({ where: { withdrawnAt: null }, orderBy: { createdAt: 'desc' } })
      const ctx = admin()
      return found && ((confirmed) => withdrawMakeup(ctx, { makeupId: found.id, confirmed }))
    },
    'cancel or restore an exam': async () => {
      const cancelled = await db.exam.findFirst({ where: { id: { in: exams }, cancelledAt: { not: null } } })
      const [examId, ctx] = [cancelled?.id ?? pick(exams), admin()]
      return (confirmed) => (cancelled ? restoreExam : cancelExam)(ctx, { examId, confirmed })
    },
    'points of a question': async () => {
      const row = await db.examQuestion.findFirstOrThrow({ where: { examId: pick(exams), state: 'IN' }, orderBy: { position: 'asc' } })
      const [points, ctx] = [pick(['5', '7.5', '20']), admin()]
      return (confirmed) => setPoints(ctx, { examId: row.examId, seen: { [row.id]: row.points.toString() }, points, confirmed })
    },
    'the right answer of a question': async () => {
      const row = await db.examQuestion.findFirstOrThrow({ where: { examId: pick(exams), state: 'IN' }, orderBy: { position: 'desc' }, include: { questionVersion: true } })
      const { version: bankVersion } = await db.question.findUniqueOrThrow({ where: { id: row.questionId } })
      const [ctx, { text, options }] = [admin(), row.questionVersion]
      const input = { examId: row.examId, examQuestionId: row.id, seenVersion: row.version, bankVersion, addAnyway: true }
      const next = { text, options: options as string[], correct: pick([0, 1, 2, 3]), difficulty: 'MEDIUM' as const }
      return (confirmed) => correctQuestion(ctx, { ...input, content: next, confirmed }) as Promise<Outcome<unknown>>
    },
    'the duration of an exam': async () => {
      const { id: examId, name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } = await db.exam.findUniqueOrThrow({ where: { id: pick(exams) } })
      const [ctx, seen] = [admin(), { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }]
      return (confirmed) => updateExam(ctx, { examId, seen, wanted: { ...seen, durationMinutes: pick([60, 65]) }, confirmed })
    },
    'a question of the bank': async () => {
      const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: pick(s.c.all) } })
      const all = await db.question.findMany({ where: { subjectId } })
      const [{ id, version, hiddenAt }, ctx] = [pick(all), pick([admin, teacher])()]
      return Math.random() < 0.5
        ? () => editQuestion(ctx, { id, seenVersion: version, content: content(), addAnyway: true }) as Promise<Outcome<unknown>>
        : () => setHidden(ctx, { id, hidden: hiddenAt === null })
    },
    // Grades
    release: async () => {
      const open = (await factsOf(await enrollmentIds())).filter((e) => !e.releasedAt && !e.endedOn && isReady(e))
      const byOffering = Map.groupBy(open, (e) => e.offering.id)
      if (open.length === 0) return null
      const [offerings, ctx] = [[...byOffering].map(([offeringId, list]) => ({ offeringId, ready: list.map(({ id }) => id) })), admin()]
      return (confirmed) => releaseGrades(ctx, { offerings, confirmed })
    },
    'end a release': async () => {
      const open = await db.gradeRelease.findMany({ where: { endedAt: null } })
      const ctx = admin()
      return open.length === 0 ? null : (confirmed) => endRelease(ctx, { enrollmentIds: [pick(open).enrollmentId], confirmed })
    },
    zero: async () => {
      const open = (await factsOf(await enrollmentIds())).filter((e) => !e.releasedAt && !e.endedOn && subjectGrade(e).missing.length > 0)
      if (open.length === 0) return null
      const [e, ctx] = [pick(open), admin()]
      const missing = { [e.id]: subjectGrade(e).missing.map((p) => p.key) }
      return (confirmed) => fillWithZero(ctx, { offeringId: e.offering.id, missing, confirmed })
    },
    'a grade of admin': async () => {
      const [e] = await factsOf([pick(await enrollmentIds())])
      const { key, entry: seen, result: seenResult } = pick(adminRow(e).parts)
      const [value, ctx] = [pick(['5', '10', '']), admin()]
      return (confirmed) => saveAdminGrade(ctx, { enrollmentId: e.id, part: key, seen, seenResult, value, confirmed })
    },
    'decide a result': async () => {
      const waiting = (await factsOf(await enrollmentIds())).flatMap(pendingResults)
      if (waiting.length === 0) return null
      const { enrollment, part, result } = pick(waiting)
      const [use, ctx] = [Math.random() < 0.7, admin()]
      return (confirmed) => decideResult(ctx, { enrollmentId: enrollment.id, examId: part.key, use, result: resultKey(result), confirmed })
    },
    percentages: async () => {
      const offeringId = s.c.o[pick(keys)]
      const [seen, activities, ctx] = [await shares(offeringId), pick(['10', '20']), admin()]
      return (confirmed) => changePercentages(ctx, { offeringId, seen, wanted: { ...seen, activities }, confirmed })
    },
    'the pass mark': async () => {
      const { passMark: seen } = await db.academicYear.findUniqueOrThrow({ where: { id: s.yearId } })
      const ctx = admin()
      return (confirmed) => changePassMark(ctx, { academicYearId: s.yearId, seen, passMark: pick(['50', '60', '80']), confirmed })
    },
    'activities of a teacher': async () => {
      const offeringId = s.c.o[pick(keys)]
      const facts = await factsOf((await db.enrollment.findMany({ where: { offeringId, endedOn: null } })).map(({ id }) => id))
      const [ctx, { activities: percentage }] = [teacher(), await shares(offeringId)]
      const grades = facts.map((e) => ({ id: e.id, value: pick(['5', '9', '']), seen: [activitiesField(e).key] }))
      return grades.length === 0 ? null : () => saveActivities(ctx, { offeringId, percentage, grades })
    },
    'recitation of the semester': async () => {
      const [ctx, studentId] = [teacher(), pick(studentIds)]
      return () => recordRecitations(ctx, { classId: s.c.id, semester: 'SECOND', recitedOn: TODAY, hizb: [7], results: [{ studentId, result: 'PASSED' }] })
    },
    'recitation of year 3': async () => {
      const [ctx, studentId] = [admin(), pick(studentIds)]
      return () => recordRecitation(ctx, { id: randomUUID(), studentId, result: pick(['PASSED', 'NOT_PASSED']), recitedOn: TODAY })
    },
    // Classes
    transfer: async () => {
      const [main, to, ctx] = [openMain(await stateOf()), pick([s.c, sameYear, sharing]), admin()]
      return main && ((confirmed) => transferStudent(ctx, { membershipId: main.id, classId: to.id, offeringIds: to.all, date: TODAY, confirmed }))
    },
    leave: async () => {
      const [main, ctx] = [openMain(await stateOf()), admin()]
      return main && (() => endMembership(ctx, { membershipId: main.id, ...ending }))
    },
    mistake: async () => {
      const [found, ctx] = [(await stateOf()).memberships.filter((m) => !m.mistakeActionId), admin()]
      return found.length === 0 ? null : (confirmed) => markAddedByMistake(ctx, { membershipId: pick(found).id, confirmed })
    },
    undo: async () => {
      const [closed, ctx] = [(await stateOf()).memberships.filter((m) => !isOpen(m)), admin()]
      return closed.length === 0 ? null : (confirmed) => undoMembership(ctx, { membershipId: closed.at(-1)!.id, confirmed })
    },
    add: async () => {
      const [{ id }, to, ctx] = [await stateOf(), pick([s.c, sameYear]), admin()]
      return (confirmed) => addStudents(ctx, { classId: to.id, studentIds: [id], offeringIds: to.all, startedOn: TODAY, confirmed })
    },
    'one subject': async () => {
      const [e, ctx] = [pick((await stateOf()).enrollments), admin()]
      if (e.endedOn) return (confirmed) => undoEnrollment(ctx, { enrollmentId: e.id, confirmed })
      return Math.random() < 0.5
        ? (confirmed) => endEnrollment(ctx, { enrollmentId: e.id, ...ending, confirmed })
        : (confirmed) => changeCountedYear(ctx, { enrollmentId: e.id, countedStudyYear: e.countedStudyYear === 1 ? 2 : 1, confirmed })
    },
    'year result': async () => {
      const [last, ctx] = [latestMain(await stateOf()), admin()]
      if (!last) return null
      if (last.result) return (confirmed) => withdrawYearResult(ctx, { membershipId: last.id, confirmed })
      return (confirmed) => recordYearResult(ctx, { memberships: [{ id: last.id, shown: last.result }], result: pick(['PASSED', 'STAYED']), confirmed })
    },
    place: async () => {
      const [last, ctx] = [latestMain(await stateOf()), admin()]
      if (!last?.result) return null
      return (confirmed) => placeStudent(ctx, { membershipId: last.id, classId: next.id, offeringIds: next.all, singles: [], confirmed })
    },
    'try the year result again': async () => { const [ctx, studentId] = [admin(), pick(studentIds)]; return () => tryAgain(ctx, { studentId }) },
    'the teacher leaves': async () => {
      const found = await db.teacherAssignment.findFirst({ where: { teacherId: s.teacher, endedOn: null, offeringId: s.c.o['a@1'] } })
      const ctx = admin()
      return found && Math.random() < 0.2 ? () => endAssignment(ctx, { assignmentId: found.id }) : null
    },
    // Lectures
    attendance: async () => {
      const { id } = pick(lectures)
      const ctx = id === lectures[0].id ? teacher() : admin() // A teacher has only the day of the lecture
      const l = await db.lecture.findUniqueOrThrow({ where: { id } })
      const text = (value: Date) => value.toISOString().slice(11, 16)
      const known = new Map((await db.attendance.findMany({ where: { lectureId: id } })).map((a) => [a.studentId, a.status]))
      const shown = { id, day: l.day.toISOString().slice(0, 10), start: text(l.startTime), end: text(l.endTime) }
      const choices = studentIds.map((student) => mark(student, pick(['PRESENT', 'LATE', 'ABSENT']), known.get(student) ?? null))
      return (confirmed) => saveAttendance(ctx, new Date(time), { lecture: shown, choices, confirmed })
    },
    'a lecture': async () => {
      const [{ id }, ctx] = [pick(lectures), admin()]
      const l = await db.lecture.findUniqueOrThrow({ where: { id } })
      const text = (value: Date) => value.toISOString().slice(11, 16)
      const shown = { id, day: l.day.toISOString().slice(0, 10), start: text(l.startTime), end: text(l.endTime), status: l.status }
      if (l.status !== 'SCHEDULED') return (confirmed) => restoreLecture(ctx, { lecture: shown, confirmed })
      return Math.random() < 0.3
        ? (confirmed) => closeLectures(ctx, { lectures: [shown], status: 'CANCELLED', confirmed })
        : (confirmed) => updateLectures(ctx, { lectures: [shown], start: pick(['09:00', '10:00']), end: '11:00', confirmed })
    },
    // Accounts and jobs
    account: async () => {
      // Without the teacher and the students, there is nothing to meet: whoever cannot log in comes back first
      const off = await db.user.findFirst({ where: { id: { in: [...studentIds, s.teacher] }, deactivatedAt: { not: null } } })
      const { id, deactivatedAt, fullName, phoneNumber } = off ?? await db.user.findUniqueOrThrow({ where: { id: pick([...studentIds, s.teacher]) } })
      const by = boss()
      const run = deactivatedAt
        ? () => reactivateAccount(by, id)
        : pick([
          () => deactivateAccount(by, id),
          async () => {
            const { idNumber } = newPerson()
            const answer = await editAccount(by, { id, fullName, phoneNumber, idNumber, shownName: fullName, shownPhone: phoneNumber })
            if (answer.success) numbers.set(id, { phoneNumber, idNumber })
            return answer
          },
        ])
      return run as unknown as Run
    },
    login: async () => {
      if (numbers.size === 0) return null
      const person = pick([...numbers.values()])
      return () => loginWithNumbers({ ...person, ipAddress: '10.9.8.7', rememberMe: false }) as Promise<Outcome<unknown>>
    },
    // The structure, books and imports
    'a subject of a class': async () => {
      const ctx = admin()
      const open = await db.classSubject.findMany({ where: { classId: sameYear.id, removedAt: null } })
      if (open.length === keys.length) return (confirmed) => removeClassSubject(ctx, { classSubjectId: pick(open).id, confirmed })
      const { subjectId, semester, id: offeringId } = await db.offering.findFirstOrThrow({
        where: { id: { in: sameYear.all, notIn: open.map((link) => link.offeringId) } },
      })
      return (confirmed) => addClassSubject(ctx, { classId: sameYear.id, semester, subjectId, offeringId, studentIds: [], confirmed })
    },
    'a class': async () => {
      const [{ name, academicYearId, studyYear }, ctx] = [await db.class.findUniqueOrThrow({ where: { id: sameYear.id } }), admin()]
      const shown = { name, academicYearId, studyYear: studyYear as 1 | 2 }
      return (confirmed) => updateClass(ctx, { id: sameYear.id, ...shown, studyYear: studyYear === 1 ? 2 : 1, shown, confirmed })
    },
    'an academic year': async () => {
      const [{ id, passMark: _, ...dates }, ctx] = [await db.academicYear.findUniqueOrThrow({ where: { id: s.yearId } }), admin()]
      const day = (value: Date) => value.toISOString().slice(0, 10)
      const { startDate, endDate, semester1Start, semester1End, semester2Start, semester2End } = dates
      const shown = {
        startDate: day(startDate), endDate: day(endDate), semester1Start: day(semester1Start), semester1End: day(semester1End),
        semester2Start: day(semester2Start), semester2End: day(semester2End),
      }
      return (confirmed) => updateAcademicYear(ctx, { id, ...shown, semester1End: pick(['2027-01-15', '2027-01-16']), shown, confirmed })
    },
    'a draft exam': async () => {
      const [ctx, { publishedAt }] = [pick([admin, teacher])(), await db.exam.findUniqueOrThrow({ where: { id: draft } })]
      const [{ subjectId }, inside] = [{ subjectId: bookSubject }, await db.examQuestion.findMany({ where: { examId: draft, state: 'IN' } })]
      const free = await db.question.findMany({ where: { subjectId, hiddenAt: null, id: { notIn: inside.map((q) => q.questionId) } }, take: 3 })
      if (free.length === 0) return null
      return pick<Run>([
        (confirmed) => addQuestions(ctx, { examId: draft, questionIds: free.map(({ id }) => id), confirmed }),
        (confirmed) => removeQuestion(ctx, { examId: draft, examQuestionId: inside[0]?.id ?? randomUUID(), take: true, confirmed }),
        publishedAt ? (confirmed) => unpublishExam(ctx, { examId: draft, confirmed }) : () => publishExam(ctx, { examId: draft }),
      ])
    },
    import: async () => {
      const [ctx, last] = [admin(), await db.questionImport.findFirst({ orderBy: { createdAt: 'desc' } })]
      if (last && Math.random() < 0.5) return () => hideImport(ctx, { importId: last.id })
      const id = (ctx.actor as { id: string }).id
      const { previewId } = await saved(prepareImport({ id }, { subjectId: bookSubject, fileName: 'x.docx', file: docx }, clock()))
      return () => importQuestions(ctx, { previewId, changed: [] })
    },
    'a new file of a book': async () => {
      const [ctx, version] = [admin(), await versionOf(bookSubject)]
      const { id: uploadId } = await readyUpload(bookSubject, { lastActivityAt: new Date(time) })
      return () => publishUpload(ctx, { subjectId: bookSubject, version, uploadId, target: { kind: 'replace', editionId: edition.id } })
    },
    'the last page of a book': async () => {
      const { currentFileId: fileId } = await db.bookEdition.findUniqueOrThrow({ where: { id: edition.id } })
      const id = pick(studentIds)
      return () => saveLastPage({ id, role: 'STUDENT' }, edition.id, { fileId, page: pick([1, 2, 3]) })
    },
    // With the real time, as the login beside it: for the clock of this test, a login that runs now is months old
    'the cleanup job': async () => {
      const { phoneNumber, idNumberHmac } = await db.user.findUniqueOrThrow({ where: { id: pick(studentIds) } })
      const attemptedAt = new Date(Date.now() - 31 * 24 * 60 * MINUTE)
      await db.loginAttempt.create({ data: { phoneNumber, idNumberHmac, successful: false, attemptedAt } })
      return async () => { await cleanLoginRecords(new Date()); return { success: true, data: null } }
    },
    'time passes': async () => async () => { time += pick([5, 20, 40]) * MINUTE; return { success: true, data: null } },
  }

  const before = await deadlocks()
  const names = Object.keys(operations)
  const often = ['start a makeup exam', 'answer', 'answer', 'hand in', 'give a makeup exam', 'release', 'release', 'decide a result', 'undo', 'undo', 'zero', 'account', 'account', 'attendance', 'activities of a teacher']
  const work = Array.from({ length: STEPS }, (_, i) => names[i] ?? pick([...names, ...often])).toSorted(() => Math.random() - 0.5)
  const answers: Record<string, Record<string, number>> = {}
  const thrown: string[] = []
  const from = Date.now()
  await Promise.all(Array.from({ length: PEOPLE }, async () => {
    for (let name = work.pop(); name; name = work.pop()) {
      let code: string
      try {
        const run = await operations[name]()
        if (!run) code = '-'
        else {
          let answer = await run([])
          for (let tries = 0; tries < 6 && fingerprints(answer).length > 0; tries++) answer = await run(fingerprints(answer))
          code = 'reason' in answer ? String(answer.reason) : codes(answer)
        }
      } catch (error) {
        code = 'THROWN'
        thrown.push(`${name}: ${error}`)
      }
      const count = (answers[name] ??= {})
      count[code] = (count[code] ?? 0) + 1
    }
  }))
  console.log(`## ${Date.now() - from} ms\n${Object.entries(answers).map(([name, count]) => `## ${name}: ${JSON.stringify(count)}`).join('\n')}`)
  expect(thrown).toEqual([])
  expect(await deadlocks()).toBe(before)

  // Two specs that disagree
  const broken: string[] = []
  const now = new Date(time)
  for (const student of (await loadStudents(db, studentIds)).values()) {
    if (student.memberships.filter((m) => m.kind === 'MAIN' && isOpen(m)).length > 1) broken.push('two open main memberships')
    const counts = student.enrollments.filter((e) => !e.endedOn)
    if (new Set(counts.map((e) => e.offering.id)).size < counts.length) broken.push('counts twice in one offering')
    if (counts.some((e) => student.memberships.find((m) => m.id === e.membershipId)!.mistakeActionId)) broken.push('counts in a mistake')
  }
  const all = await db.examAttempt.findMany({ where: { studentId: { in: studentIds } }, include: { answers: true, makeup: true }, orderBy: { startedAt: 'asc' } })
  for (const [i, x] of all.entries()) {
    if (x.answers.some(({ savedAt }) => savedAt > x.endsAt)) broken.push(`an answer after the end of ${x.id}`)
    if (x.makeup && x.endsAt > x.makeup.endsAt) broken.push(`${x.id} is longer than the makeup exam`)
    for (const y of all.slice(i + 1)) {
      if (x.examId === y.examId && x.studentId === y.studentId && y.startedAt < x.endsAt) broken.push(`two running attempts: ${x.id} ${y.id}`)
    }
  }

  // Nothing without its audit entry. The rows of `fill` have none
  const entries = await db.auditLog.findMany({ orderBy: [{ createdAt: 'asc' }] })
  const number = (pattern: RegExp) => entries.filter(({ action }) => pattern.test(action)).length
  const makeups = await db.examMakeup.count()
  expect({
    attempts: all.filter((x) => x.makeupId).length, submitted: all.filter((x) => x.endKind === 'SUBMITTED').length, makeups,
    entered: await db.enteredGrade.count({ where: { savedAt: { gt: NOW }, value: { not: null } } }), releases: await db.gradeRelease.count(),
    attendance: (await db.attendanceValue.count()) > 0, practice: await db.practiceExam.count({ where: { studentId: { notIn: studentIds } } }),
  }).toEqual({
    attempts: number(/^exam_attempt_started$/), submitted: number(/^exam_attempt_submitted$/), makeups: number(/^makeup_granted$/),
    entered: number(/^(activities_grade_(recorded|changed)|admin_grade_saved)$/), releases: number(/^subject_grade_released$/), attendance: true, practice: 0,
  })

  const roles = new Map((await db.user.findMany()).map(({ id, role }) => [id, role]))
  const facts = await loadFacts(db, await enrollmentIds(), now)
  // What waits for a decision is on the list of admin, so nothing waits unseen
  const idsOf = (list: PendingResult[]) => list.map(({ enrollment, part, result }) => `${enrollment.id} ${part.key} ${resultKey(result)}`).toSorted()
  expect(idsOf(await waitingResults(db, now))).toEqual(idsOf(facts.flatMap(pendingResults)))
  let behindMakeups = 0
  for (const e of facts) {
    if (!e.releasedAt || e.endedOn) continue
    const g = subjectGrade(e)
    if (!g.final) broken.push(`a release that is not complete: ${e.id}`)
    for (const { part, inUse, result } of pendingResults(e)) {
      if (inUse!.source === 'ADMIN' || inUse!.attemptId !== result.attemptId || samePoints(inUse!, result)) continue
      // A correction changes final grades at once. Only a makeup exam that hid the result at that moment lets it wait (grades 3.3, 7.5)
      const { correctedAt } = await db.exam.findUniqueOrThrow({ where: { id: part.key } })
      const own = await db.examMakeup.findMany({ where: { examId: part.key, studentId: e.studentId }, include: { attempts: true } })
      const wasHidden = correctedAt && own.some((m) =>
        m.createdAt <= correctedAt && (!m.withdrawnAt || m.withdrawnAt > correctedAt) && (m.endsAt > correctedAt || m.attempts.length > 0))
      if (wasHidden) behindMakeups++
      else broken.push(`a correction got lost: ${e.id}`)
    }
    const last = e.entered.get(ACTIVITIES)
    if (last && roles.get(last.savedById) === 'TEACHER' && last.savedAt >= e.releasedAt) broken.push(`a teacher changed a final grade: ${e.id}`)
    const own = entries.filter(({ details, action }) => (details as { enrollmentId?: string }).enrollmentId === e.id && action !== 'exam_result_declined')
    const { action, details } = own.at(-1)!
    const { grade, new: later } = details as { grade?: string; new?: string }
    if (/^subject_grade_/.test(action) && g.final && (later ?? grade) !== staffText(g, e.offering.passMark)) {
      broken.push(`${e.id}: the audit log says ${later ?? grade}, the grade is ${staffText(g, e.offering.passMark)}, after ${own.map((x) => x.action)}`)
    }
  }
  console.log(`## corrections that wait behind a makeup exam: ${behindMakeups}`)
  expect(broken).toEqual([])
}, 600_000)
