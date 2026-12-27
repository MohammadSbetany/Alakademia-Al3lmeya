import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { published, question, as, school, T, attemptsTable } from './world'

it('the database refuses what the code should never do', async () => {
  await attemptsTable()
  const s = await school(1), [q] = await published(s, 2), id = randomUUID()
  const ctx = as(s.admin, 'ADMIN', T('11-01T08:00')), other = await question(ctx, s.subjectId)
  const bad: [string, () => Promise<unknown>, RegExp][] = [
    ['delete an exam', () => db.$executeRaw`DELETE FROM exams WHERE id = ${s.midterm}::uuid`, /History/],
    ['delete a question of an exam', () => db.$executeRaw`DELETE FROM exam_questions`, /History/],
    ['delete an answer key', () => db.$executeRaw`DELETE FROM answer_keys`, /History/],
    ['truncate the bank', () => db.$executeRaw`TRUNCATE questions CASCADE`, /History/],
    ['change a version', () => db.$executeRaw`UPDATE question_versions SET text = 'x'`, /History/],
    ['a second midterm', () => db.$executeRaw`INSERT INTO exams (id, offering_id, type, percentage, created_at, updated_at) VALUES (${id}::uuid, ${s.offeringId}::uuid, 'MIDTERM', 40, now(), now())`, /23505/],
    ['a question twice in an exam', () => db.$executeRaw`INSERT INTO exam_questions (id, exam_id, question_id, version, position, points, state, added_at, updated_at) VALUES (${id}::uuid, ${s.midterm}::uuid, ${q}::uuid, 1, 9, 1, 'IN', now(), now())`, /23505/],
    ['a version that does not exist', () => db.$executeRaw`UPDATE exam_questions SET version = 7 WHERE question_id = ${q}::uuid`, /23503/],
    ['a bank version that does not exist', () => db.$executeRaw`UPDATE questions SET version = 7 WHERE id = ${q}::uuid`, /23503/],
    ['the same text and options twice', () => db.$executeRaw`UPDATE questions SET exact_key = (SELECT exact_key FROM questions WHERE id = ${q}::uuid) WHERE id = ${other}::uuid`, /23505/],
    ['points 0', () => db.$executeRaw`UPDATE exam_questions SET points = 0`, /23514/],
    ['points above 100', () => db.$executeRaw`UPDATE exam_questions SET points = 100.01`, /23514/],
    ['a demo exam with a percentage', () => db.$executeRaw`INSERT INTO exams (id, offering_id, type, name, percentage, created_at, updated_at) VALUES (${id}::uuid, ${s.offeringId}::uuid, 'DEMO', 'x', 5, now(), now())`, /23514/],
    ['a midterm with a name', () => db.$executeRaw`UPDATE exams SET name = 'x' WHERE id = ${s.midterm}::uuid`, /23514/],
    ['a published exam without an end', () => db.$executeRaw`UPDATE exams SET ends_at = NULL WHERE id = ${s.midterm}::uuid`, /23514/],
    ['a duration longer than the exam', () => db.$executeRaw`UPDATE exams SET duration_minutes = 181 WHERE id = ${s.midterm}::uuid`, /23514/],
    ['601 minutes', () => db.$executeRaw`UPDATE exams SET duration_minutes = 601, ends_at = ends_at + interval '1 day' WHERE id = ${s.midterm}::uuid`, /23514/],
  ]
  const wrong: string[] = []
  for (const [name, run, expected] of bad) { try { await run(); wrong.push(`${name}: accepted`) } catch (e) { if (!expected.test(String(e))) wrong.push(`${name}: ${String(e).slice(-200)}`) } }
  expect(wrong).toEqual([])
})
