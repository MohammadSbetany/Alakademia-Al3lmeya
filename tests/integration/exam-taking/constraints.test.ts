import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { newMakeup, published, school, T, type School } from '../exams/world'
import { ownerDb } from '../setup/owner-db'

const TABLES = ['exam_answers', 'exam_attempts', 'exam_intro_answers']
const at = (time: string) => T(`11-10T${time}`)

let s: School
let questions: string[]
let foreign: string
let intro: string
/** One that runs, one that was submitted, and one whose time was over at 10:00 */
let runs: string
let sent: string
let over: string

const newAttempt = async (studentId: string, data: Partial<Prisma.ExamAttemptUncheckedCreateInput> = {}) => {
  const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { studentId } })
  const row = { examId: s.midterm, studentId, enrollmentId, startedAt: at('09:00'), endsAt: at('10:00'), endsSetAt: at('09:00') }
  return (await db.examAttempt.create({ data: { ...row, questionOrder: questions, ...data } })).id
}
const newAnswer = (attemptId: string, data: Partial<Prisma.ExamAnswerUncheckedCreateInput> = {}) =>
  db.examAnswer.create({
    data: { attemptId, examId: s.midterm, questionId: questions[1], optionKey: 1, page: 1, place: 1, savedAt: at('09:30'), ...data },
  })
const change = (id: string, data: Prisma.ExamAttemptUncheckedUpdateInput) => db.examAttempt.update({ where: { id }, data })
const newIntro = (data: Partial<Prisma.ExamIntroAnswerUncheckedCreateInput>) =>
  db.examIntroAnswer.create({ data: { attemptId: sent, questionId: intro, boxes: [], ...data } })

beforeAll(async () => {
  s = await school(5)
  const other = await school(0)
  await published(s)
  await published(other)
  const ids = async (examId: string) => (await db.examQuestion.findMany({ where: { examId } })).map(({ id }) => id)
  questions = await ids(s.midterm)
  ;[foreign] = await ids(other.midterm)
  intro = (await db.examIntroQuestion.create({
    data: { examId: s.midterm, seriesId: s.midterm, position: 1, type: 'OPEN', text: 'x', boxes: [], required: true, createdAt: at('08:00') },
  })).id
  ;[runs, sent, over] = [await newAttempt(s.students[0]), await newAttempt(s.students[1]), await newAttempt(s.students[2])]
  for (const id of [runs, sent, over]) await newAnswer(id, { questionId: questions[0] })
  await newIntro({ attemptId: runs, text: 'x' })
  await change(sent, { endsAt: at('09:40'), endsSetAt: at('09:40'), endKind: 'SUBMITTED' })
})

it('the catalog has exactly the designed checks and triggers', async () => {
  const checks = await db.$queryRaw<{ line: string }[]>`
    SELECT conname::text AS "line" FROM pg_constraint
    WHERE contype IN ('c', 'x') AND conrelid::regclass::text = ANY(${TABLES}) ORDER BY 1`
  expect(checks.map(({ line }) => line)).toEqual([
    'exam_answers_values', 'exam_attempts_end', 'exam_attempts_times', 'exam_intro_answers_one',
  ])
  const triggers = await db.$queryRaw<{ line: string }[]>`
    SELECT format('%s %s', tgrelid::regclass, tgname) AS "line" FROM pg_trigger
    WHERE NOT tgisinternal AND tgenabled = 'O' AND tgrelid::regclass::text = ANY(${TABLES})`
  expect(triggers.map(({ line }) => line).sort()).toEqual([
    'exam_answers refuse_delete', 'exam_answers refuse_late_answer', 'exam_answers refuse_truncate',
    'exam_attempts keep_attempt_ended', 'exam_attempts refuse_delete', 'exam_attempts refuse_new_start', 'exam_attempts refuse_truncate',
    'exam_attempts refuse_wrong_place',
    'exam_intro_answers refuse_delete', 'exam_intro_answers refuse_truncate', 'exam_intro_answers refuse_update',
    'exam_intro_answers refuse_wrong_place',
  ])
})

describe('one attempt (9.1)', () => {
  it('refuses a second one in the exam, also for requests at the same time', async () => {
    const all = await Promise.allSettled([1, 2, 3, 4].map(() => newAttempt(s.students[3])))
    expect(all.filter((one) => one.status === 'fulfilled')).toHaveLength(1)
    await expect(newAttempt(s.students[3])).rejects.toMatchObject({ code: 'P2002' })
  })

  it('refuses a second one in a makeup exam, and the makeup exam of another student', async () => {
    const makeupId = await newMakeup(s, s.students[0], at('13:00'), at('14:00'))
    await expect(newAttempt(s.students[1], { makeupId })).rejects.toMatchObject({ code: 'P2003' })
    await newAttempt(s.students[0], { makeupId })
    await expect(newAttempt(s.students[0], { makeupId })).rejects.toMatchObject({ code: 'P2002' })
  })
})

describe('the database refuses', () => {
  const ENDED = 'This attempt has ended'
  const HISTORY = 'History cannot be deleted or rewritten'

  it.each<[string, string, () => Promise<unknown>]>([
    ['an answer after a submission, also with an earlier time', ENDED, () => newAnswer(sent, { savedAt: at('09:10') })],
    ['another answer after a submission', ENDED, () => db.examAnswer.updateMany({ where: { attemptId: sent }, data: { optionKey: 3 } })],
    ['an answer at the deadline', ENDED, () => newAnswer(over, { savedAt: at('10:00') })],
    ['an answer that moves to another attempt', ENDED, () => db.examAnswer.updateMany({ where: { attemptId: sent }, data: { attemptId: runs } })],
    ['a question of another exam', 'exam_answers_exam_question_id_exam_id_fkey', () => newAnswer(runs, { questionId: foreign })],
    ['option 5', 'exam_answers_values', () => newAnswer(runs, { optionKey: 5 })],
    ['a later end after a submission', ENDED, () => change(sent, { endsAt: at('11:00'), endsSetAt: at('09:45'), endKind: null })],
    ['a later end after the deadline', ENDED, () => change(over, { endsAt: at('11:00'), endsSetAt: at('10:00') })],
    ['another start', HISTORY, () => change(runs, { startedAt: at('09:01') })],
    ['another order', HISTORY, () => change(runs, { questionOrder: [] })],
    ['an end before the start', 'exam_attempts_times', () => change(runs, { endsAt: at('08:59') })],
    ['an action that ends it in the future', 'exam_attempts_end', () => change(runs, { endKind: 'WITHDRAWN', endsSetAt: at('09:30') })],
    ['another answer before the exam', HISTORY, () => ownerDb.examIntroAnswer.updateMany({ data: { text: 'y' } })],
    ['an empty answer before the exam', 'exam_intro_answers_one', () => newIntro({ text: '' })],
    ['one of 1,001 characters', 'exam_intro_answers_one', () => newIntro({ text: 'ا'.repeat(1001) })],
    ['one without text and boxes', 'exam_intro_answers_one', () => newIntro({ boxes: [] })],
    ['one with both', 'exam_intro_answers_one', () => newIntro({ text: 'x', boxes: [1] })],
    ['box 11', 'exam_intro_answers_one', () => newIntro({ boxes: [10] })],
    ['deleting an answer', HISTORY, () => ownerDb.examAnswer.deleteMany()],
    ['deleting an attempt', HISTORY, () => ownerDb.examAttempt.deleteMany()],
    ['deleting an answer before the exam', HISTORY, () => ownerDb.examIntroAnswer.deleteMany()],
    ['emptying the answers', HISTORY, () => ownerDb.$executeRaw`TRUNCATE exam_answers`],
    ['emptying the attempts', HISTORY, () => ownerDb.$executeRaw`TRUNCATE exam_attempts CASCADE`],
    ['emptying the answers before the exam', HISTORY, () => ownerDb.$executeRaw`TRUNCATE exam_intro_answers`],
  ])('%s', async (_case, message, run) => {
    await expect(run()).rejects.toThrow(message)
  })

  it('NULL in place of a list, which a check would accept', async () => {
    await expect(db.$executeRaw`
      INSERT INTO exam_intro_answers (attempt_id, intro_question_id, text, boxes) VALUES (${sent}::uuid, ${intro}::uuid, NULL, NULL)`
    ).rejects.toThrow('not-null')
  })
})

it('allows a later end while it runs, and an answer one millisecond before the deadline', async () => {
  await change(runs, { endsAt: at('11:00'), endsSetAt: at('09:59') })
  await newAnswer(runs, { savedAt: new Date(at('11:00').getTime() - 1) })
  await newIntro({ text: 'ا'.repeat(1000) })
})

it('refuses a late answer also when a temporary table has the name of the attempts', async () => {
  const run = ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE TEMPORARY TABLE exam_attempts ON COMMIT DROP AS
      SELECT id, NULL::text AS end_kind, 'infinity'::timestamptz AS ends_at FROM exam_attempts`
    await tx.$executeRaw`UPDATE exam_answers SET option_key = 3 WHERE attempt_id = ${sent}::uuid`
  })
  await expect(run).rejects.toThrow('This attempt has ended')
})
