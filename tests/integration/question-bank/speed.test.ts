import { beforeAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { bankPage, findBanks, randomQuestions, type Viewer } from '@/lib/db/queries/question-bank'
import type { BankFilter } from '@/lib/question-bank'
import { subject } from '../academics/world'
import { school, T, type School } from '../exams/world'
import { ownerDb } from '../setup/owner-db'

// 2.9: 5,000 questions of this bank among 100,000, and 6,000 questions in 60 exams

const NOW = T('11-20T09:00')
const LIMIT_MS = 2_000
let s: School

beforeAll(async () => {
  s = await school(0)
  const subjects = [s.subjectId]
  for (let i = 1; i < 20; i++) subjects.push(await subject(`بنك ${i}`))
  // Made by the database itself, because 100,000 single operations would take minutes. Each md5 gives 8 words of 4 letters
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO questions (id, subject_id, version, exact_key, similar_key, search_text, added_by_id, created_at, updated_at)
      SELECT gen_random_uuid(), sub, 1, md5(sub::text || n), md5(sub::text || n), (
          SELECT string_agg(regexp_replace(md5(sub::text || n || w), '(.{4})', '\\1 ', 'g'), '') FROM generate_series(1, 6) w
        ), ${s.admin}::uuid, ${NOW}::timestamptz - n * interval '1 minute', now()
      FROM unnest(${subjects}::uuid[]) sub, generate_series(1, 5000) n`
    await tx.$executeRaw`
      INSERT INTO question_versions (question_id, number, text, options, option_keys, exact_key, similar_key, saved_by_id, created_at)
      SELECT id, 1, search_text, ARRAY['1', '2', '3', '4'], ARRAY[1, 2, 3, 4], exact_key, similar_key, added_by_id, created_at FROM questions`
    await tx.$executeRaw`
      INSERT INTO answer_keys (question_id, number, correct_key, difficulty)
      SELECT id, 1, 1, (ARRAY['EASY', 'MEDIUM', 'HARD'])[1 + abs(hashtext(id::text)) % 3]::"Difficulty" FROM questions`
  }, { timeout: 100_000 })
  await db.$executeRaw`
    INSERT INTO exams (id, offering_id, type, name, percentage, created_at, updated_at, starts_at, ends_at, duration_minutes, published_at)
    SELECT gen_random_uuid(), ${s.offeringId}::uuid, 'DEMO', 'x' || i, 0, ${NOW}, now(),
      ${NOW}::timestamptz - interval '60 days', ${NOW}::timestamptz + (i - 30) * interval '1 day', 60, ${NOW} FROM generate_series(1, 60) i`
  await db.$executeRaw`
    INSERT INTO exam_questions (id, exam_id, question_id, version, position, points, added_at, updated_at)
    SELECT gen_random_uuid(), e.id, q.id, 1, q.n, 1, ${NOW}, now()
    FROM exams e, LATERAL (
      SELECT id, (row_number() OVER ())::int AS n FROM (
        SELECT id FROM questions WHERE subject_id = ${s.subjectId}::uuid ORDER BY md5(id::text || e.id::text) LIMIT 100
      ) picked
    ) q WHERE e.type = 'DEMO'`
  await ownerDb.$executeRaw`ANALYZE`
}, 120_000)

async function slowest(run: () => Promise<unknown>): Promise<number> {
  let worst = 0
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    await run()
    worst = Math.max(worst, performance.now() - start)
  }
  return worst
}

it.each<[string, BankFilter, number]>([
  ['the first page', {}, 1],
  ['the last page', {}, 250],
  ['one word', { search: 'abcd' }, 1],
  ['two letters', { search: 'ab' }, 1],
  ['three words', { search: 'ab cd ef' }, 1],
  ['nothing found', { search: 'xxxx' }, 1],
  ['all filters', { search: 'a', used: false, hidden: false, difficulty: 'EASY' }, 1],
])('answers within 2 seconds: %s', async (_name, filter, page) => {
  for (const v of [{ id: s.admin, role: 'ADMIN' }, { id: s.teacher, role: 'TEACHER' }] satisfies Viewer[]) {
    expect(await slowest(() => bankPage(db, s.subjectId, filter, v, { page, now: NOW }))).toBeLessThan(LIMIT_MS)
  }
})

it('counts all banks and picks random questions within 2 seconds', async () => {
  const v: Viewer = { id: s.admin, role: 'ADMIN' }
  const banks = await findBanks(db, v)
  expect(banks.reduce((sum, { EASY, MEDIUM, HARD }) => sum + EASY + MEDIUM + HARD, 0)).toBe(100_000)
  expect(await slowest(() => findBanks(db, v))).toBeLessThan(LIMIT_MS)
  const counts = { EASY: 10, MEDIUM: 10, HARD: 10 }
  expect(await slowest(() => randomQuestions(db, v, { examId: s.midterm, includeUsed: false, counts }))).toBeLessThan(LIMIT_MS)
})
