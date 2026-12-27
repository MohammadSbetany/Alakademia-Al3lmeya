import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getMarks, getReadyResults, type ExamView } from '@/lib/ready-results/view'
import { db } from '@/lib/db'
import { examResultsOf } from '@/lib/db/queries/exam-points'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { answerVersions, countReady, findReady, findReadyClasses, findReadyStudents, lastGradeChanges, readyChoices } from '@/lib/db/queries/ready-results'
import { NOW, randomWorld } from '../grades/random-world'

const seed = Number(process.env.SEED ?? 1)
const note = (text: string) => appendFileSync('measured.txt', text + '\n')
const names = (m: string | null) => (m ?? '').split('\n').filter((l) => /^\u200F\d+\. /.test(l)).map((l) => l.replace(/^\u200F\d+\. /, '')).sort()

it('finds the same names as a second program in Python, for random students', async () => {
  const world = await randomWorld(seed, Number(process.env.STUDENTS ?? 1500))
  await db.user.updateMany({ where: { id: { in: world.students.filter((_, i) => i % 25 === 0) } }, data: { deactivatedAt: NOW } })
  const before = await db.$queryRaw`SELECT sum(n_tup_ins + n_tup_upd + n_tup_del)::text AS n FROM pg_stat_xact_user_tables`
  const exams: ExamView[] = [], times: number[] = []
  for (let page = 1, pages = 1; page <= pages; page++) {
    const t = performance.now(), r = await getReadyResults({ page: String(page) }, NOW)
    times.push(performance.now() - t); pages = r.pages; exams.push(...r.exams)
  }
  expect(new Set(exams.map((e) => e.id)).size).toBe(exams.length)
  const t = performance.now(); await getMarks(exams.slice(0, 20).map((e) => e.id), null, NOW); const marks = performance.now() - t
  note(`seed ${seed} ${JSON.stringify(world.counts)}: a page of 20 exams ${Math.round(Math.min(...times))} to ${Math.round(Math.max(...times))} ms, the marks of 20 exams ${Math.round(marks)} ms`)
  // Which step takes the time?
  const ids = exams.slice(0, 20).map((e) => e.id), step = async <T>(name: string, run: () => Promise<T>) => { const best: number[] = []; let r!: T; for (let i = 0; i < 4; i++) { const t = performance.now(); r = await run(); best.push(performance.now() - t) } note(`  ${name}: ${Math.round(Math.min(...best))} ms`); return r }
  const found = await step('findReady', () => findReady(db, {}, NOW, { examIds: ids })), offeringIds = [...new Set(found.map((e) => e.offeringId))]
  await step('countReady', () => countReady(db, {}, NOW)); await step('choices', () => readyChoices(db, NOW)); await step('classes', () => findReadyClasses(db, offeringIds))
  const students = await step('students', () => findReadyStudents(db, offeringIds, null)), e = students.map((x) => x.enrollmentId)
  const facts = await step(`loadFacts of ${e.length} enrollments`, () => loadFacts(db, e, NOW))
  await step('examResultsOf', () => examResultsOf(db, facts.flatMap((f) => f.offering.exams.map((x) => ({ examId: x.id, studentId: f.studentId }))), NOW))
  await step('lastGradeChanges', () => lastGradeChanges(db, ids, e)); await step('versions', () => answerVersions(db, ids))
  await step('page', () => getReadyResults({}, NOW)); await step('page of one class', () => getReadyResults({ class: exams[0].classes[0].id }, NOW)); await step('marks', () => getMarks(ids, null, NOW))
  const file = join(mkdtempSync(join(tmpdir(), 'ready-')), 'got.json')
  writeFileSync(file, JSON.stringify(Object.fromEntries(exams.map((e) => [e.id, { openMakeups: e.openMakeups, classes: Object.fromEntries(e.classes.map((c) => [c.id, names(c.message)])) }]))))
  const url = new URL(process.env.DATABASE_URL!), env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: url.pathname.slice(1), PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password) }
  const out = spawnSync('python3', ['tests/ready/second_names.py', file, NOW.toISOString()], { encoding: 'utf8', env, maxBuffer: 1e8 })
  note(`seed ${seed} ${out.stdout}${out.stderr}`)
  expect(out.status, out.stdout + out.stderr).toBe(0)
})
