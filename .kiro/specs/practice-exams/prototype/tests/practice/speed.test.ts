import { appendFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { it } from 'vitest'
import { db } from '@/lib/db'
import { savePractice } from '@/lib/practice'
import { as, ok, school } from '../exams/world'
import { errorOf, listOf, make, NOW, pageOf } from './help'

const say = (x: string) => appendFileSync('measurements.txt', `${x}\n`)
const stats = (all: number[]) => { all.sort((a, b) => a - b); return `median ${all[all.length >> 1].toFixed(0)} ms, slowest ${all.at(-1)!.toFixed(0)} ms (${all.length})` }
const timed = async <X>(work: () => Promise<X>, into: number[]) => { const t = performance.now(); const r = await work(); into.push(performance.now() - t); return r }

// The numbers in measurements.txt are of the older code, which also compared every question with the exams. The present code does less
it('5,000 questions, 60 unreleased exams with 100 questions each, 300,000 older practice exams', async () => {
  const s = await school(60)
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE TEMP TABLE n ON COMMIT DROP AS SELECT i, gen_random_uuid() AS id FROM generate_series(1, 5000) i`
    await tx.$executeRaw`INSERT INTO questions (id, subject_id, version, exact_key, similar_key, search_text, added_by_id, created_at, updated_at)
      SELECT id, ${s.subjectId}::uuid, 1, 'e' || i, md5('s' || i) || md5('t' || i), 'x', ${s.admin}::uuid, ${NOW}, ${NOW} FROM n`
    await tx.$executeRaw`INSERT INTO question_versions (question_id, number, text, options, option_keys, exact_key, similar_key, saved_by_id, created_at)
      SELECT id, 1, repeat('كلمة ', 20) || i, ARRAY['أ','ب','ج','د'], '{1,2,3,4}', 'e' || i, md5('s' || i) || md5('t' || i), ${s.admin}::uuid, ${NOW} FROM n`
    await tx.$executeRaw`INSERT INTO answer_keys (question_id, number, correct_key, difficulty) SELECT id, 1, 1 + i % 4, 'EASY' FROM n`
    await tx.$executeRaw`INSERT INTO exams (id, offering_id, type, name, percentage, created_at, updated_at)
      SELECT gen_random_uuid(), ${s.offeringId}::uuid, 'DEMO', 'تجريبي ' || i, 0, ${NOW}, ${NOW} FROM generate_series(1, 60) i`
    await tx.$executeRaw`INSERT INTO exam_questions (id, exam_id, question_id, version, position, points, added_at, updated_at)
      SELECT gen_random_uuid(), e.id, q.id, 1, q.i, 1, ${NOW}, ${NOW} FROM (SELECT id, row_number() OVER () AS x FROM exams WHERE type = 'DEMO') e JOIN n q ON q.i BETWEEN e.x * 40 AND e.x * 40 + 99`
    await tx.$executeRaw`INSERT INTO practice_exams (id, student_id, subject_id, day, day_number, question_count, created_at, submitted_at, correct)
      SELECT gen_random_uuid(), u.id, ${s.subjectId}::uuid, date '2026-10-31' - d, k, 10, timestamptz '2026-10-31 08:00Z' - d * interval '1 day', timestamptz '2026-10-31 08:00Z' - d * interval '1 day', 5
      FROM users u, generate_series(1, 100) d, generate_series(1, 50) k WHERE u.role = 'STUDENT'`
    await tx.$executeRaw`INSERT INTO practice_questions (practice_exam_id, place, question_id, version, option_key)
      SELECT p.id, k, n.id, 1, 1 FROM practice_exams p, generate_series(1, 10) k, n WHERE p.day > date '2026-10-11' AND n.i = 2600 + k + p.day_number * 10`
  }, { timeout: 100_000 })
  await db.$executeRawUnsafe('ANALYZE')
  const [size] = await db.$queryRaw<{ rows: number; mb: number }[]>`SELECT count(*)::int AS rows, (pg_total_relation_size('practice_questions') / 1048576)::int AS mb FROM practice_questions`
  say(`practice_questions: ${size.rows} rows, ${size.mb} MB`)
  const one: number[] = [], ids = s.students.map(() => randomUUID())
  for (let i = 0; i < 20; i++) ok(await timed(() => make(as(s.students[i], 'STUDENT', NOW), s.subjectId, 30, null, ids[i]), one))
  say(`create, 30 questions, one after the other: ${stats(one)}`)
  const many: number[] = []
  const all = await Promise.all(s.students.slice(20).map((x, i) => timed(() => make(as(x, 'STUDENT', NOW), s.subjectId, 30, null, ids[20 + i]), many)))
  say(`create, 40 students at once: ${stats(many)}, ${all.map(errorOf).filter((e) => e === 'saved').length} saved`)
  const save: number[] = [], page: number[] = [], list: number[] = [], submit: number[] = []
  for (let i = 0; i < 20; i++) {
    const x = s.students[i], me = as(x, 'STUDENT', NOW)
    await timed(() => pageOf(x, ids[i]), page); await timed(() => listOf(x), list)
    ok(await timed(() => savePractice(me, { id: ids[i], answers: [[1, 1]], submit: false }), save))
    ok(await timed(() => savePractice(me, { id: ids[i], answers: [[2, 1]], submit: true }), submit))
  }
  say(`open the page: ${stats(page)}\nlist: ${stats(list)}\nsave one answer: ${stats(save)}\nsubmit: ${stats(submit)}`)
}, 110_000)
