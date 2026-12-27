import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { dump } from './helpers/dump'
import { NOW, randomWorld } from './helpers/random-world'

// Random students against a second program in Python, written from the requirements, that reads the tables itself (design 3.7).
// Needs python3 and psql. A longer run: SEEDS=1,2,3 STUDENTS=2000

const SEEDS = (process.env.SEEDS ?? '1,2').split(',').map(Number)
const STUDENTS = Number(process.env.STUDENTS ?? 150)

const folder = mkdtempSync(join(tmpdir(), 'grades-'))
afterAll(() => rmSync(folder, { recursive: true }))

const url = new URL(process.env.DATABASE_URL!)
const env = {
  ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: url.pathname.slice(1),
  PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
}
function secondProgram(site: unknown) {
  const file = join(folder, 'site.json')
  writeFileSync(file, JSON.stringify(site))
  const program = join(import.meta.dirname, 'helpers/second_calculation.py')
  const { status, stdout, stderr } = spawnSync('python3', [program, file, NOW.toISOString()], { encoding: 'utf8', env, maxBuffer: 1e8 })
  return { status, stderr, stdout }
}
/** How often the second program saw this */
const seen = (stdout: string, name: string) => Number(new RegExp(`"${name}": (\\d+)`).exec(stdout)?.[1] ?? 0)

it.each(SEEDS)('gives the same grades, averages and situations as a second program (seed %i)', async (seed) => {
  const { students } = await randomWorld(seed, STUDENTS)
  const site = await dump(students, NOW)
  const { status, stdout, stderr } = secondProgram(site)
  if (process.env.STUDENTS) console.log(stdout)
  expect([status, stderr, stdout.split('different: ')[1]]).toEqual([0, '', '0\n'])
  // The world has the cases that matter
  for (const name of [
    'students', 'overall grades', 'counting repeats', 'years with one semester', 'failed', 'waiting results', 'total not 100', 'situation PASSED',
    'situation WAITS', 'part MOVED', 'part ZERO', 'part ADMIN', 'part RESULT',
  ]) expect([name, seen(stdout, name) > 0]).toEqual([name, true])

  // One grade in one place is another one
  const wrong = structuredClone(site)
  const { enrollments } = wrong[students.find((id) => Object.values(wrong[id].enrollments).some((e) => e.final))!]
  const final = Object.values(enrollments).find((e) => e.final)!
  final.passed = !final.passed
  expect(secondProgram(wrong)).toMatchObject({ status: 1, stdout: expect.stringContaining('different: 1\n') })
}, 120_000)
