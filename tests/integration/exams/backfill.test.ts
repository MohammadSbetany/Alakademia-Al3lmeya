import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { ownerDb as db } from '../setup/owner-db' // Before the last migration, the app role has no rights
import { recreateDatabase, testDatabase } from '../setup/test-db'

// The migrations of the exams on a database that already has offerings (7.1)

const root = join(import.meta.dirname, '../../..')
const [TABLES, RULES] = ['20261227123000_question_bank_exams', '20261227123100_question_bank_exams_rules']
const folder = mkdtempSync(join(tmpdir(), 'alakademia-exams-'))

/** Runs `prisma migrate deploy` in a copy of the project that has only these migrations */
function migrate(choose: (name: string) => boolean) {
  const migrations = join(folder, 'prisma/migrations')
  mkdirSync(migrations, { recursive: true })
  for (const name of readdirSync(join(root, 'prisma/migrations')).filter(choose)) {
    cpSync(join(root, 'prisma/migrations', name), join(migrations, name), { recursive: true })
  }
  execFileSync(process.execPath, [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
    cwd: folder,
    env: { ...process.env, DATABASE_URL: testDatabase().url, CHECKPOINT_DISABLE: '1' },
    stdio: 'pipe',
  })
}

beforeAll(async () => {
  cpSync(join(root, 'prisma/schema.prisma'), join(folder, 'prisma/schema.prisma'))
  cpSync(join(root, 'prisma.config.ts'), join(folder, 'prisma.config.ts'))
  writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  await db.$disconnect()
  await recreateDatabase(testDatabase().url)
  migrate((name) => name < TABLES || name === 'migration_lock.toml')
}, 30_000)

afterAll(() => rmSync(folder, { recursive: true }))

it('gives every offering from before one midterm and one final, with their audit entries', async () => {
  // Raw SQL: the Prisma client already knows the columns of later migrations
  await db.$executeRaw`
    INSERT INTO academic_years (id, start_date, end_date, semester1_start, semester1_end, semester2_start, semester2_end, updated_at)
    VALUES (gen_random_uuid(), '2026-09-01', '2027-06-30', '2026-09-01', '2027-01-15', '2027-02-01', '2027-06-30', now())`
  await db.$executeRaw`INSERT INTO subjects (id, name, updated_at) SELECT gen_random_uuid(), 'مادة ' || i, now() FROM generate_series(1, 5) i`
  await db.$executeRaw`
    INSERT INTO offerings (id, subject_id, academic_year_id, semester, updated_at)
    SELECT gen_random_uuid(), s.id, y.id, 'FIRST', now() FROM subjects s, academic_years y`
  await db.$disconnect()

  migrate((name) => name === TABLES || name === RULES)

  const offerings = await db.$queryRaw<{ id: string }[]>`SELECT id FROM offerings`
  expect(offerings).toHaveLength(5)
  const exams = await db.exam.findMany()
  const pairs = offerings.flatMap(({ id }) => [`${id} FINAL`, `${id} MIDTERM`])
  expect(exams.map((e) => `${e.offeringId} ${e.type}`).sort()).toEqual(pairs.sort())
  for (const e of exams) {
    expect(e).toMatchObject({
      name: null, startsAt: null, endsAt: null, durationMinutes: null, shuffleQuestions: false, shuffleOptions: false,
      publishedAt: null, cancelledAt: null, releasedAt: null, createdById: null,
    })
    expect(e.percentage.toString()).toBe('40')
    expect(Math.abs(Date.now() - e.createdAt.getTime())).toBeLessThan(60_000)
  }
  const entries = await db.auditLog.findMany()
  expect(entries.every((entry) => entry.action === 'exam_created' && entry.userId === null)).toBe(true)
  const expected = exams.map((e) => ({ automatic: true, examId: e.id, offeringId: e.offeringId, type: e.type, percentage: '40' }))
  const byExam = (a: { examId: string }, b: { examId: string }) => a.examId.localeCompare(b.examId)
  expect((entries.map((entry) => entry.details) as typeof expected).sort(byExam)).toEqual(expected.sort(byExam))
})
