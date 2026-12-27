import { db } from '@/lib/db'
import { ownExam } from '@/lib/db/queries/own-exams'
import { openAttempt, saveAnswers, startAttempt, type Choice } from '@/lib/exams/attempts'
import type { Person } from './people'
import { as, done, minutesAfter, SeedError } from './tools'

type Sitting = {
  startsAt: Date
  /** How many questions get an answer, and how many of these answers are right */
  answered: number
  right: number
  /** When the student submitted, in minutes after the start. Without it the attempt runs until its time is over */
  submittedAfter?: number
}

/** One student takes an exam, with the same steps as the page of the exam: start, open, save, submit */
export async function sit(student: Person, examId: string, { startsAt, answered, right, submittedAfter }: Sitting): Promise<void> {
  // Not in the list of this exam, for example because someone has moved this student by hand
  if (!(await ownExam(db, student.id, examId, startsAt))) return
  const intro = (await db.examIntroQuestion.findMany({ where: { examId, retiredAt: null }, orderBy: { position: 'asc' } }))
    .map(({ id, type }) => (type === 'OPEN' ? { id, text: 'لا توجد ملاحظات', boxes: [] } : { id, text: null, boxes: [0] }))
  const { attemptId } = await done(() => startAttempt(as(student, startsAt), { examId, arrivedAt: startsAt, intro }))
  const state = await done(() => openAttempt(as(student, startsAt), { attemptId, arrivedAt: startsAt }))
  if (state.state !== 'RUNNING') throw new SeedError('examTaking.over')

  const { page = 1, tag, questions = [] } = state
  const keys = await correctKeys(examId)
  const choices = questions.slice(0, answered).map(({ id }, i): Choice => {
    const key = keys.get(id)!
    return [id, i < right ? key : (key % 4) + 1, page, i + 1]
  })
  const saved = { attemptId, page, tag }
  // A page saves some seconds after a choice, and once more with the submission
  const savedAt = minutesAfter(startsAt, 4)
  if (choices.length > 0) {
    await done(() => saveAnswers(as(student, savedAt), { ...saved, arrivedAt: savedAt, choices, submit: false }))
  }
  if (submittedAfter === undefined) return
  const moment = minutesAfter(startsAt, submittedAfter)
  await done(() => saveAnswers(as(student, moment), { ...saved, arrivedAt: moment, choices: [], submit: true }))
}

async function correctKeys(examId: string): Promise<Map<string, number>> {
  const questions = await db.examQuestion.findMany({
    where: { examId }, select: { id: true, questionVersion: { select: { answerKey: { select: { correctKey: true } } } } },
  })
  return new Map(questions.map(({ id, questionVersion }) => [id, questionVersion.answerKey!.correctKey]))
}
