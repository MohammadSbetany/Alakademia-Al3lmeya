import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import type { Outcome } from '@/lib/academics'
import { markAddedByMistake, undoMembership } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { waitingResults } from '@/lib/db/queries/grade-lists'
import { giveMakeups, setPoints } from '@/lib/exams'
import { openAttempt, startAttempt } from '@/lib/exams/attempts'
import { ACTIVITIES, pendingResults } from '@/lib/grades'
import { decideResult, releaseGrades } from '@/lib/grades/operations'
import { setRequiredHizb } from '@/lib/grades/recitations'
import { resultKey } from '@/lib/grades/staff-view'
import { deleteOldPreviews, importQuestions, prepareImport } from '@/lib/question-import'
import { lines, makeDocx, Q } from '../../unit/question-import/make-docx'
import { codes, insist, saved, subject } from '../academics/world'
import { openPage, student } from '../exam-taking/world'
import { asAdmin, enter, factOf, fill, gradeSchool, newMakeup, NOW, parts, release, sit } from '../grades/world'
import { duringTheWait, waitingForLocks } from '../setup/locks'

// Two operations, where one is held in the middle of its work until the other one has run or waits too

const A = 'a@1'
const MINUTE = 60_000
const from = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE)
type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0]

/** Both wait at the same table, after everything that they have read before */
async function bothWait<X, Y>(hold: (tx: Tx) => Promise<unknown>, first: () => Promise<X>, second: () => Promise<Y>): Promise<[X, Y]> {
  let answers: [Promise<X>, Promise<Y>] | undefined
  await db.$transaction(async (tx) => {
    await hold(tx)
    const one = first()
    await waitingForLocks(1)
    answers = [one, second()]
    await waitingForLocks(2)
  })
  return Promise.all(answers!)
}

it('two equal first entries of the required hizb: one is saved, and the other one is right too', async () => {
  const s = await gradeSchool()
  const input = { studyYear: 1 as const, semester: 'FIRST' as const, seen: [], numbers: [3] }
  const send = () => setRequiredHizb(asAdmin(s.admin), input)
  const answers = await bothWait((tx) => tx.$executeRaw`LOCK TABLE required_hizb IN SHARE MODE`, send, send)
  expect(answers.map(codes)).toEqual(['saved', 'saved'])
  expect(await db.auditLog.count({ where: { action: 'recitation_hizb_changed' } })).toBe(1)
})

it('a release right after a makeup exam, while the hand-in still waits: nothing is lost, and admin decides about the new points', async () => {
  const s = await gradeSchool()
  const [one] = s.students
  const examId = s.exams[A].midterm
  await sit(one.id, s.exams[A].final, 20)
  await enter(s, one.e[A], ACTIVITIES, '20')
  await newMakeup(s, one.id, examId, from(-60).toISOString(), NOW.toISOString())
  const { attemptId } = await saved(startAttempt(student(one.id, from(-50)), { examId, arrivedAt: from(-50), intro: [] }))
  const page = await openPage(student(one.id, from(-49)), attemptId)
  const questions = await db.examQuestion.findMany({ where: { examId }, include: { questionVersion: { include: { answerKey: true } } } })
  const right = questions.map((q) => page.choice(q.id, q.questionVersion.answerKey!.correctKey))

  const inTime = new Date(NOW.getTime() - 500)
  const handIn = await duringTheWait(
    (tx) => tx.$executeRaw`LOCK TABLE exam_answers IN SHARE MODE`,
    () => page.send(student(one.id, inTime), right, { submit: true }),
    () => saved(insist((confirmed) =>
      releaseGrades(asAdmin(s.admin, from(1)), { offerings: [{ offeringId: s.c.o[A], ready: [one.e[A]] }], confirmed })))
  )
  expect(handIn).toMatchObject({ success: true, data: { state: 'ENDED', by: 'SUBMITTED', lost: 0 } })
  expect(await parts(one.e[A], from(2))).toBe('RESULT 0/20, RESULT 20/20, ACTIVITIES 20/20')
  const waiting = pendingResults(await factOf(one.e[A], from(2)))
  expect(waiting.map(({ part, result }) => [part.key, result.attemptId, String(result.points.n)])).toEqual([[examId, attemptId, '20']])
})

it('a student starts while admin marks the class as a mistake: the attempt is there, but nobody can use it until admin undoes the mark', async () => {
  const s = await gradeSchool()
  const [one] = s.students
  const examId = s.exams[A].midterm
  const now = new Date('2026-11-10T09:10:00Z')
  const { membershipId } = one
  // The audit entry is the last thing that both save
  const [started, marked] = await bothWait<Outcome<{ attemptId: string }>, Outcome<null>>(
    (tx) => tx.$executeRaw`LOCK TABLE audit_logs IN SHARE MODE`,
    () => startAttempt(student(one.id, now), { examId, arrivedAt: now, intro: [] }),
    () => markAddedByMistake(asAdmin(s.admin, now), { membershipId, confirmed: [] })
  )
  expect([started, marked].map(codes)).toEqual(['saved', 'saved'])
  const open = () => openAttempt(student(one.id, now), { attemptId: started.success ? started.data.attemptId : randomUUID(), arrivedAt: now })
  expect(codes(await open())).toBe('auth.forbidden')
  await saved(insist((confirmed) => undoMembership(asAdmin(s.admin, now), { membershipId, confirmed })))
  expect(codes(await open())).toBe('saved')
})

it('the cleanup deletes an old preview while admin imports it: the import is saved', async () => {
  const s = await gradeSchool()
  const subjectId = await subject('استيراد')
  const { previewId } = await saved(prepareImport({ id: s.admin }, { subjectId, fileName: 'x.docx', file: await makeDocx(lines(Q)) }, NOW))
  const nextDay = from(24 * 60 + 1)
  const answer = await duringTheWait(
    (tx) => tx.$executeRaw`LOCK TABLE question_imports IN SHARE MODE`,
    () => importQuestions(asAdmin(s.admin, nextDay), { previewId, changed: [] }),
    async () => expect(await deleteOldPreviews(nextDay)).toBe(1)
  )
  expect(codes(answer)).toBe('saved')
  expect(await db.question.count({ where: { subjectId } })).toBeGreaterThan(0)
})

it('a correction while a makeup exam hides the result of a final grade: the grade stays, and then admin finds the new points on the list', async () => {
  const s = await gradeSchool()
  const [one] = s.students
  const [examId, id] = [s.exams[A].midterm, one.e[A]]
  await fill(s, one, A, 10, 20, '15')
  await release(s, id)
  const by = (minutes: number) => asAdmin(s.admin, from(minutes))
  const list = async (minutes: number) => (await waitingResults(db, from(minutes))).map(({ part, result }) => [part.key, resultKey(result)])
  await saved(insist((confirmed) =>
    giveMakeups(by(1), { examId, studentIds: [one.id], startsAt: from(1), endsAt: from(71), confirmed })))
  const question = await db.examQuestion.findFirstOrThrow({ where: { examId, position: 1 } })
  await saved(insist((confirmed) =>
    setPoints(by(10), { examId, seen: { [question.id]: question.points.toString() }, points: '30', confirmed })))
  expect([await parts(id, from(20)), await list(20)]).toEqual(['RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20', []])

  // The student did not take the makeup exam, so the corrected result counts again
  const [[key, result], ...others] = await list(80)
  expect([key, others]).toEqual([examId, []])
  await saved(insist((confirmed) => decideResult(by(80), { enrollmentId: id, examId, use: true, result, confirmed })))
  expect([await parts(id, from(80)), await list(80)]).toEqual(['RESULT 30/40, RESULT 20/20, ACTIVITIES 15/20', []])
})
