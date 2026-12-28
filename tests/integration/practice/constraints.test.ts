import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { newQuestion, newVersion, content, school, T, type School } from '../exams/world'
import { ownerDb } from '../setup/owner-db'

const TABLES = ['practice_exams', 'practice_questions', 'question_reports']
const NOW = T('11-01T08:00')
const DAY = new Date('2026-11-01T00:00:00Z')
const REFUSED = 'History cannot be deleted or rewritten'
const after = (ms: number) => new Date(NOW.getTime() + ms)
const HOURS_24 = 24 * 3_600_000

let s: School
let question: string
let submitted: string
let replaced: string
let open: string
let report: string
let number = 0

type Data = Partial<Prisma.PracticeExamUncheckedCreateInput>
/** With one question */
async function practice(data: Data = {}): Promise<string> {
  const { id } = await db.practiceExam.create({
    data: {
      id: randomUUID(), studentId: s.students[0], subjectId: s.subjectId, day: DAY, dayNumber: (number += 1),
      questionCount: 5, createdAt: NOW, ...data,
      questions: { create: { place: 1, questionId: question, version: 1 } },
    },
  })
  return id
}
const newReport = (data: Partial<Prisma.QuestionReportUncheckedCreateInput> = {}) =>
  db.questionReport.create({
    data: { studentId: s.students[0], questionId: question, version: 1, day: DAY, text: 'خطأ', createdAt: NOW, ...data },
  })
const exam = (id: string, data: Prisma.PracticeExamUncheckedUpdateInput) => db.practiceExam.update({ where: { id }, data })
const answer = (practiceExamId: string, data: Prisma.PracticeQuestionUncheckedUpdateManyInput) =>
  db.practiceQuestion.updateMany({ where: { practiceExamId }, data })

beforeAll(async () => {
  s = await school(2)
  question = await newQuestion(s)
  await newVersion(s, question, content())
  submitted = await practice()
  await exam(submitted, { submittedAt: NOW, score: 0 })
  replaced = await practice()
  await exam(replaced, { replacedAt: NOW })
  open = await practice()
  report = (await newReport()).id
})

const read = async (query: Promise<{ line: string }[]>) => (await query).map(({ line }) => line)

it('has exactly the designed checks and partial indexes', async () => {
  expect(await read(db.$queryRaw`
    SELECT conname::text AS "line" FROM pg_constraint
    WHERE contype = 'c' AND conrelid::regclass::text = ANY(${TABLES}) ORDER BY conname::text COLLATE "C"`)).toEqual([
    'practice_exams_end', 'practice_exams_numbers', 'practice_exams_score', 'practice_questions_values',
    'question_reports_closed', 'question_reports_text',
  ])
  expect(await read(db.$queryRaw`
    SELECT i.indexrelid::regclass::text AS "line" FROM pg_index i
    WHERE i.indpred IS NOT NULL AND i.indrelid::regclass::text = ANY(${TABLES}) ORDER BY 1`)).toEqual([
    'practice_exams_one_unfinished', 'question_reports_open',
  ])
})

describe('duplicates', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['a second unfinished practice exam in the subject (1.11)', () => practice()],
    ['the same number of the day', () => practice({ dayNumber: 1, submittedAt: NOW, score: 0 })],
    ['a question twice', () => db.practiceQuestion.create({ data: { practiceExamId: open, place: 2, questionId: question, version: 1 } })],
    ['a second report of the version (5.4)', () => newReport()],
  ])('refuses %s', async (_case, create) => {
    await expect(create()).rejects.toMatchObject({ code: 'P2002' })
  })

  it('accepts one of another student, and a report of another version', async () => {
    await practice({ studentId: s.students[1] })
    await newReport({ studentId: s.students[1] })
    await newReport({ version: 2 })
  })
})

describe('values', () => {
  it.each<[string, string, () => Promise<unknown>]>([
    ['4 questions', 'practice_exams_numbers', () => practice({ questionCount: 4 })],
    ['31 questions', 'practice_exams_numbers', () => practice({ questionCount: 31 })],
    ['a submission without a score', 'practice_exams_score', () => exam(open, { submittedAt: NOW })],
    ['a score without a submission', 'practice_exams_score', () => exam(open, { score: 1 })],
    ['a score above the number of questions', 'practice_exams_score', () => exam(open, { submittedAt: NOW, score: 6 })],
    ['a submission after 24 hours (3.6)', 'practice_exams_end', () => exam(open, { submittedAt: after(HOURS_24), score: 1 })],
    ['a submission before the creation', 'practice_exams_end', () => exam(open, { submittedAt: after(-1), score: 1 })],
    ['submitted and replaced', 'practice_exams_end', () => exam(open, { submittedAt: NOW, score: 1, replacedAt: NOW })],
    ['option 5', 'practice_questions_values', () => answer(open, { optionKey: 5 })],
    ['place 31', 'practice_questions_values', () =>
      db.practiceQuestion.create({ data: { practiceExamId: replaced, place: 31, questionId: question, version: 2 } })],
    ['a report without a text', 'question_reports_text', () => newReport({ text: '' })],
    ['a report of 501 characters', 'question_reports_text', () => newReport({ text: 'ا'.repeat(501) })],
    ['a closed report without a person', 'question_reports_closed', () =>
      db.questionReport.update({ where: { id: report }, data: { closedAt: NOW } })],
  ])('refuses %s', async (_case, constraint, run) => {
    await expect(run()).rejects.toThrow(constraint)
  })
})

describe('history', () => {
  it.each<[string, () => Promise<unknown>, () => Promise<unknown>]>([
    ['practice_exams', () => ownerDb.practiceExam.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE practice_exams CASCADE`],
    ['practice_questions', () => ownerDb.practiceQuestion.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE practice_questions`],
    ['question_reports', () => ownerDb.questionReport.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE question_reports`],
  ])('refuses DELETE and TRUNCATE on %s', async (table, remove, truncate) => {
    await expect(remove()).rejects.toThrow(`${REFUSED}: DELETE on ${table}`)
    await expect(truncate()).rejects.toThrow(`${REFUSED}: TRUNCATE on`)
  })

  it('refuses every change after the submission and after a newer one (3.5)', async () => {
    for (const id of [submitted, replaced]) {
      await expect(answer(id, { optionKey: 1 })).rejects.toThrow('This practice exam has ended')
      await expect(exam(id, { replacedAt: null, submittedAt: null, score: null })).rejects.toThrow(`${REFUSED}: UPDATE on practice_exams`)
    }
    await expect(exam(submitted, { score: 5 })).rejects.toThrow(REFUSED)
  })

  it('refuses a late answer also when a temporary table has the name of the practice exams', async () => {
    const run = ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`CREATE TEMPORARY TABLE practice_exams ON COMMIT DROP AS
        SELECT id, NULL::timestamptz AS submitted_at, NULL::timestamptz AS replaced_at FROM practice_exams`
      await tx.$executeRaw`UPDATE practice_questions SET option_key = 3 WHERE practice_exam_id = ${submitted}::uuid`
    })
    await expect(run).rejects.toThrow('This practice exam has ended')
  })

  it('refuses other questions, another student or another text', async () => {
    const changes: (() => Promise<unknown>)[] = [
      () => answer(open, { version: 2 }), () => answer(open, { place: 2 }), () => exam(open, { studentId: s.students[1] }),
      () => exam(open, { createdAt: after(1) }), () => exam(open, { dayNumber: 99 }),
      () => db.questionReport.update({ where: { id: report }, data: { text: 'x' } }),
      () => db.questionReport.update({ where: { id: report }, data: { studentId: s.students[1] } }),
      () => db.questionReport.update({ where: { id: report }, data: { examId: s.midterm } }),
    ]
    for (const change of changes) await expect(change()).rejects.toThrow(REFUSED)
  })

  it('allows an answer, the last possible submission, and closing a report and opening it again', async () => {
    await answer(open, { optionKey: 4 })
    await answer(open, { optionKey: 1 })
    await exam(open, { submittedAt: after(HOURS_24 - 1), score: 1 })
    const close = (data: Prisma.QuestionReportUncheckedUpdateInput) => db.questionReport.update({ where: { id: report }, data })
    await close({ closedAt: NOW, closedById: s.admin })
    await close({ closedAt: null, closedById: null })
  })
})
