import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { findReadyClasses } from '@/lib/db/queries/ready-results'
import { getMarks, getReadyResults, type ExamView } from '@/lib/ready-results'
import { NOW, randomWorld } from '../grades/helpers/random-world'
import { namesIn } from './helpers/read'

// Random students against a second program in Python, written from the requirements, that reads the tables itself (design §13).
// Needs python3 and psql. A longer run: SEEDS=1,2,3 STUDENTS=1000

const SEEDS = (process.env.SEEDS ?? '1,2').split(',').map(Number)
const STUDENTS = Number(process.env.STUDENTS ?? 200)

const folder = mkdtempSync(join(tmpdir(), 'ready-'))
afterAll(() => rmSync(folder, { recursive: true }))

const url = new URL(process.env.DATABASE_URL!)
const env = {
  ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: url.pathname.slice(1),
  PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
}
type Site = Record<string, { openMakeups: number; classes: Record<string, string[]> }>
function secondProgram(site: Site) {
  const file = join(folder, 'site.json')
  writeFileSync(file, JSON.stringify(site))
  const program = join(import.meta.dirname, 'helpers/second_names.py')
  const { status, stdout, stderr } = spawnSync('python3', [program, file, NOW.toISOString()], { encoding: 'utf8', env, maxBuffer: 1e8 })
  return { status, stderr, seen: JSON.parse(stdout || '{}') as Record<string, number> }
}
async function timed<T>(run: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now()
  return [await run(), performance.now() - start]
}

it.each(SEEDS)('lists the same names as a second program (seed %i)', async (seed) => {
  const { students } = await randomWorld(seed, STUDENTS)
  await db.user.updateMany({ where: { id: { in: students.filter((_, i) => i % 25 === 0) } }, data: { deactivatedAt: NOW } })

  const exams: ExamView[] = []
  const times: number[] = []
  for (let page = 1, pages = 1; page <= pages; page++) {
    const [list, time] = await timed(() => getReadyResults({ page: String(page) }, NOW))
    pages = list.pages
    exams.push(...list.exams)
    times.push(time)
  }
  // With one subquery for each class, this took more than a second
  const offeringIds = (await db.offering.findMany({ select: { id: true } })).map(({ id }) => id)
  const classTimes: number[] = []
  for (let i = 0; i < 3; i++) classTimes.push((await timed(() => findReadyClasses(db, offeringIds)))[1])
  const [marks, markTime] = await timed(() => getMarks(exams.slice(0, 20).map((exam) => exam.id), null, NOW))
  expect(marks).toEqual(Object.fromEntries(exams.slice(0, 20).map((exam) => [exam.id, exam.mark])))

  const site: Site = Object.fromEntries(exams.map(({ id, openMakeups, classes }) =>
    [id, { openMakeups, classes: Object.fromEntries(classes.map((c) => [c.id, namesIn(c.message).sort()])) }]))
  const { status, stderr, seen } = secondProgram(site)
  if (process.env.STUDENTS) console.log({ seen, slowestPage: Math.max(...times), markTime, classTimes })
  expect([status, stderr, seen.different]).toEqual([0, '', 0])
  // The world has the cases that matter. With many students, no message is empty
  for (const name of ['names RESULT', 'names ADMIN', 'names MOVED', 'deactivated', 'single classes', 'open makeups']) {
    expect([name, seen[name] > 0]).toEqual([name, true])
  }
  expect(Math.min(...classTimes)).toBeLessThan(200)
  expect(Math.min(...times)).toBeLessThan(2_000)

  // One name in one message is another one
  const wrong = structuredClone(site)
  const list = Object.values(wrong).flatMap((exam) => Object.values(exam.classes)).find((names) => names.length > 0)!
  list[0] += '!'
  expect(secondProgram(wrong)).toMatchObject({ status: 1, seen: { different: 1 } })
}, 120_000)
