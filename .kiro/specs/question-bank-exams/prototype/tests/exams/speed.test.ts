import { appendFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { beforeAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { hebronDay } from '@/lib/academics/calendar'
import { importQuestions, prepareImport } from '@/lib/question-import/operations'
import { bankPage, randomQuestions } from '@/lib/db/queries/question-bank'
import { pickForPractice, stillAllowed } from '@/lib/db/queries/practice-questions'
import { examReleases } from '@/lib/db/queries/exam-release'
import { makeDocx, p, r } from '../docx/make-docx'
import { as, attemptsTable, ok, school, subject, T, type School } from './world'

const say = (x: string) => { appendFileSync('measurements.txt', `${x}\n`); console.log(x) }
const L = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي', M = ['َ', 'ُ', 'ِ', 'ْ', 'ّ', '']
const pick = <X>(a: ArrayLike<X>) => a[Math.floor(Math.random() * a.length)]
const words = Array.from({ length: 3000 }, () => Array.from({ length: 3 + Math.floor(Math.random() * 5) }, () => pick(L) + pick(M)).join(''))
const some = (n: number) => Array.from({ length: n }, () => pick(words)).join(' ')
const line = (t: string) => p(t.split(' ').reduce<string[]>((a, w, i) => { if (i % 3) a[a.length - 1] += ` ${w}`; else a.push((i ? ' ' : '') + w); return a }, []).map((x) => r(x)).join(''))
const file = (n: number) => makeDocx(Array.from({ length: n }, (_, i) => [`${i + 1}. ${some(20)}؟`, `أ) ${some(6)}`, `ب) ${some(6)}`, `ج) ${some(6)}`, `د) ${some(6)}`,
  `الإجابة: ${pick('أبجد')}`, `الصعوبة: ${pick(['سهل', 'متوسط', 'صعب'])}`, ''].map(line).join('')).join(''))
const NOW = T('11-01T08:00')
async function time(name: string, work: () => Promise<unknown>, times = 15) {
  const all: number[] = []
  for (let i = 0; i < times; i++) { const a = performance.now(); await work(); all.push(performance.now() - a) }
  all.sort((a, b) => a - b)
  say(`${name}: median ${all[Math.floor(times / 2)].toFixed(1)} ms, slowest ${all[times - 1].toFixed(1)} ms`)
  return all[times - 1]
}
let s: School
const subjects: string[] = []
beforeAll(async () => { await attemptsTable(); s = await school(2) })

it('imports 5,000 questions into 20 banks', async () => {
  say(`\n--- ${new Date().toISOString().slice(0, 10)}: import, search, practice filter, release`)
  const ctx = as(s.admin, 'ADMIN', NOW)
  for (let i = 0; i < 20; i++) {
    const id = i === 0 ? s.subjectId : await subject(`بنك ${i}`); subjects.push(id)
    const data = file(5000), delay = monitorEventLoopDelay({ resolution: 1 })
    delay.enable()
    const a = performance.now()
    const { previewId } = ok(await prepareImport({ id: s.admin }, { subjectId: id, fileName: 'a.docx', file: data }, NOW))
    const b = performance.now()
    const row = await db.importPreview.findUniqueOrThrow({ where: { id: previewId } })
    const c = performance.now()
    const { imported } = ok(await importQuestions(ctx, { previewId, changed: [] }))
    const d = performance.now(); delay.disable()
    expect(imported).toBeGreaterThan(4990)
    if (i < 3 || i === 19) say(`import ${i}: preview ready ${(b - a).toFixed(0)} ms, preview read again ${(c - b).toFixed(0)} ms (${(JSON.stringify(row.items).length / 1e6).toFixed(1)} M characters), saved ${(d - c).toFixed(0)} ms, longest block ${(delay.max / 1e6).toFixed(0)} ms`)
    if (i === 0) { // The same file again: everything is in the bank
      const again = performance.now()
      const { previewId: second } = ok(await prepareImport({ id: s.admin }, { subjectId: id, fileName: 'a.docx', file: data }, NOW))
      const items = (await db.importPreview.findUniqueOrThrow({ where: { id: second } })).items as any[]
      expect(items.every((q) => q.problems.some((x: any) => x.code === 'inBank'))).toBe(true)
      say(`the same file again: ${(performance.now() - again).toFixed(0)} ms`)
    }
  }
  expect(await db.question.count()).toBeGreaterThan(99_900)
}, 600_000)

const viewer = () => ({ id: s.admin, role: 'ADMIN' as const }), teacher = () => ({ id: s.teacher, role: 'TEACHER' as const })
const plain = (w: string) => w.replace(/\p{M}/gu, '')
async function searches(title: string) {
  let worst = 0
  const run = async (name: string, f: any, v: any = viewer(), page = 1) => { worst = Math.max(worst, await time(`${title}, ${name}`, () => bankPage(db, s.subjectId, typeof f === 'function' ? f() : f, v, page, NOW))) }
  await run('no search', {}); await run('last page', {}, viewer(), 250)
  await run('one word', () => ({ search: plain(pick(words)) })); await run('two letters', () => ({ search: plain(pick(words)).slice(0, 2) }))
  await run('three words', () => ({ search: `${plain(pick(words))} ${plain(pick(words))} ${plain(pick(words))}` }))
  await run('nothing found', { search: 'كلمةغيرموجودة' })
  await run('teacher, word, not used, easy', () => ({ search: plain(pick(words)), used: false, difficulty: 'EASY' }), teacher())
  return worst
}

it('searches', async () => {
  const z = performance.now()
  await db.$executeRaw`ANALYZE`
  say(`analyze ${(performance.now() - z).toFixed(0)} ms`)

  // 60 exams of the subject with 100 questions each
  await db.$executeRaw`INSERT INTO exams (id, offering_id, type, name, percentage, created_at, created_by_id, starts_at, ends_at, duration_minutes, published_at, updated_at)
    SELECT gen_random_uuid(), ${s.offeringId}::uuid, 'DEMO', 'تجريبي ' || i, 0, ${NOW}, ${s.admin}::uuid, ${NOW}::timestamptz - interval '60 days', ${NOW}::timestamptz + (i - 30) * interval '1 day' + interval '1 hour', 1, ${NOW}, ${NOW} FROM generate_series(1, 60) i`
  await db.$executeRaw`INSERT INTO exam_questions (id, exam_id, question_id, version, position, points, state, added_at, updated_at)
    SELECT gen_random_uuid(), e.id, q.id, 1, q.n, 1, 'IN', ${NOW}, ${NOW} FROM exams e, LATERAL (
      SELECT id, row_number() OVER ()::int AS n FROM (SELECT id FROM questions WHERE subject_id = ${s.subjectId}::uuid AND e.id IS NOT NULL ORDER BY md5(id::text || e.id::text) LIMIT 100) x) q WHERE e.type = 'DEMO'`
  await db.$executeRaw`ANALYZE`
  expect(await searches('without pg_trgm')).toBeLessThan(500)
  const word = plain(words[0])
  const found = (await bankPage(db, s.subjectId, { search: word }, viewer(), 1, NOW)).total
  await db.$executeRaw`CREATE EXTENSION pg_trgm`
  const a = performance.now()
  await db.$executeRaw`CREATE INDEX trgm ON questions USING gin (search_text gin_trgm_ops)`
  await db.$executeRaw`ANALYZE questions`
  const size = await db.$queryRaw<any[]>`SELECT pg_size_pretty(pg_relation_size('trgm')) AS i, pg_size_pretty(pg_total_relation_size('questions')) AS t`
  say(`pg_trgm index: ${(performance.now() - a).toFixed(0)} ms to build, ${size[0].i}, table with indexes ${size[0].t}`)
  const like = (w: string) => db.$queryRaw`SELECT count(*) FROM questions WHERE subject_id = ${s.subjectId}::uuid AND search_text LIKE ${`%${w}%`}`
  const pos = (w: string) => db.$queryRaw`SELECT count(*) FROM questions WHERE subject_id = ${s.subjectId}::uuid AND strpos(search_text, ${w}) > 0`
  await time('count with pg_trgm (LIKE), one word', () => like(plain(pick(words)))); await time('count without (strpos), one word', () => pos(plain(pick(words))))
  await time('count with pg_trgm (LIKE), two letters', () => like(plain(pick(words)).slice(0, 2)))
  await db.$executeRaw`DROP INDEX trgm`; await db.$executeRaw`DROP EXTENSION pg_trgm`
  expect((await bankPage(db, s.subjectId, { search: words[0] }, viewer(), 1, NOW)).total).toBe(found)
}, 300_000)

it('random selection, practice and release', async () => {
  await time('random selection for an exam', () => randomQuestions(db, { subjectId: s.subjectId, examId: s.midterm, offeringId: s.offeringId, includeUsed: false, counts: { EASY: 10, MEDIUM: 10, HARD: 10 } }))
  // Similar copies: 300 pairs with the same similar_key
  await db.$executeRaw`UPDATE questions q SET similar_key = o.similar_key FROM (
      SELECT id, similar_key, row_number() OVER (ORDER BY id) AS n FROM questions WHERE subject_id = ${s.subjectId}::uuid) o,
      (SELECT id, row_number() OVER (ORDER BY id DESC) AS n FROM questions WHERE subject_id = ${s.subjectId}::uuid) c
    WHERE c.id = q.id AND c.n = o.n AND o.n <= 300`
  await db.$executeRaw`ANALYZE questions`
  const today = hebronDay(NOW)
  const slow = await time('practice: 50 random questions, 60 exams with 100 questions', () => pickForPractice(db, s.subjectId, s.students[0], 50, NOW, today), 30)
  const ids = (await pickForPractice(db, s.subjectId, s.students[0], 50, NOW, today)).map((q) => q.id)
  expect(ids).toHaveLength(50)
  expect((await stillAllowed(db, s.subjectId, s.students[0], ids, NOW, today)).size).toBe(50)
  await time('practice: check 50 questions again', () => stillAllowed(db, s.subjectId, s.students[0], ids, NOW, today), 30)
  expect(slow).toBeLessThan(500)
  // The same answer as a slow and simple calculation
  const left = new Set((await pickForPractice(db, s.subjectId, s.students[0], 5001, NOW, today)).map((q) => q.id))
  const all = await db.question.findMany({ where: { subjectId: s.subjectId } })
  const open = await db.examQuestion.findMany({ where: { exam: { type: 'DEMO', endsAt: { gt: NOW } } }, include: { questionVersion: true } })
  const secret = new Set(open.map((q) => q.questionId)), alike = new Set(all.filter((q) => secret.has(q.id)).map((q) => q.similarKey))
  open.forEach((q) => alike.add(q.questionVersion.similarKey))
  const expected = all.filter((q) => !secret.has(q.id) && !alike.has(q.similarKey))
  say(`practice: ${left.size} of ${all.length} allowed, ${secret.size} in open exams, ${all.length - left.size - secret.size} only similar`)
  expect(left).toEqual(new Set(expected.map((q) => q.id)))
  await db.$executeRaw`INSERT INTO exams (id, offering_id, type, name, percentage, created_at, created_by_id, starts_at, ends_at, duration_minutes, published_at, updated_at)
    SELECT gen_random_uuid(), ${s.offeringId}::uuid, 'ADDITIONAL', 'إضافي ' || i, 10, ${NOW}, ${s.admin}::uuid, ${NOW}, ${NOW}::timestamptz + interval '1 day', 1, ${NOW}, ${NOW} FROM generate_series(1, 2000) i`
  await db.$executeRaw`INSERT INTO exam_makeups (id, exam_id, student_id, starts_at, ends_at, created_by_id, created_at, updated_at)
    SELECT gen_random_uuid(), e.id, u, ${NOW}, ${NOW}::timestamptz + interval '2 days', ${s.admin}::uuid, ${NOW}, ${NOW} FROM exams e, unnest(${s.students}::uuid[]) u WHERE e.type = 'ADDITIONAL'`
  await db.$executeRaw`ANALYZE`
  const exams = (await db.exam.findMany({ select: { id: true }, where: { type: 'ADDITIONAL' } })).map((e) => e.id)
  await time('release of 20 exams', () => examReleases(db, exams.slice(0, 20), NOW), 30)
  await time('release of 2,000 exams with 4,000 makeups', () => examReleases(db, exams, NOW))
}, 300_000)
