import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { school } from '../exams/world'
import { ownerDb } from '../setup/owner-db'
import { made, NOW, questionsOf } from './world'

it('creates a practice exam within 2 seconds when the bank has 5,000 questions (1.12)', async () => {
  const s = await school(1)
  await ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE TEMP TABLE n ON COMMIT DROP AS SELECT i, gen_random_uuid() AS id FROM generate_series(1, 5000) i`
    await tx.$executeRaw`
      INSERT INTO questions (id, subject_id, version, exact_key, similar_key, search_text, added_by_id, created_at, updated_at)
      SELECT id, ${s.subjectId}::uuid, 1, 'e' || i, 's' || i, repeat('كلمة ', 60) || i, ${s.admin}::uuid, ${NOW}, ${NOW} FROM n`
    await tx.$executeRaw`
      INSERT INTO question_versions (question_id, number, text, options, option_keys, exact_key, similar_key, saved_by_id, created_at)
      SELECT id, 1, repeat('كلمة ', 20) || i, ARRAY['أ','ب','ج','د'], '{1,2,3,4}', 'e' || i, 's' || i, ${s.admin}::uuid, ${NOW} FROM n`
    await tx.$executeRaw`INSERT INTO answer_keys (question_id, number, correct_key, difficulty) SELECT id, 1, 1 + i % 4, 'EASY' FROM n`
  })
  const start = performance.now()
  const id = await made(s.students[0], s.subjectId, NOW, { count: 30 })
  expect(performance.now() - start).toBeLessThan(2000)
  expect(new Set(await questionsOf(id)).size).toBe(30)
}, 30_000)
