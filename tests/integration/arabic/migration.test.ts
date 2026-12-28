import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { ownerDb as db } from '../setup/owner-db' // Before the last migration, the app role has no rights
import { recreateDatabase, testDatabase } from '../setup/test-db'

// The migration of the search on a database that is already in use

const root = join(import.meta.dirname, '../../..')
const NEW = '20261228100000_arabic_search'
const folder = mkdtempSync(join(tmpdir(), 'alakademia-search-'))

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
  migrate((name) => name < NEW || name === 'migration_lock.toml')
})

afterAll(() => rmSync(folder, { recursive: true }))

it('fills the search of names, subjects and questions that exist, and changes nothing else', async () => {
  // Raw SQL: the Prisma client already knows the new columns
  await db.$executeRaw`
    INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    SELECT gen_random_uuid(), name, '0590000000', md5(name), '0000', 'ADMIN', '2026-01-01' FROM unnest(ARRAY['أحمد مُصطفى', 'آية']) name`
  await db.$executeRaw`INSERT INTO subjects (id, name, updated_at) VALUES (gen_random_uuid(), 'السيرة', '2026-01-01')`
  await db.$executeRaw`
    WITH q AS (
      INSERT INTO questions (id, subject_id, version, exact_key, similar_key, search_text, added_by_id, created_at, updated_at)
      SELECT gen_random_uuid(), s.id, 1, 'exact', 'similar', E'ما حكم الصلاة\nسنة\nعلى\n\nرائد', u.id, '2026-01-01', '2026-01-01'
      FROM subjects s, users u WHERE u.full_name = 'آية' RETURNING *
    )
    INSERT INTO question_versions (question_id, number, text, options, option_keys, exact_key, similar_key, saved_by_id, created_at)
    SELECT id, 1, 'x', ARRAY['1', '2', '3', '4'], ARRAY[1, 2, 3, 4], exact_key, similar_key, added_by_id, created_at FROM q`
  const rest = () => db.$queryRaw`
    SELECT to_jsonb(u) - 'search_name' AS row FROM users u UNION ALL SELECT to_jsonb(s) - 'search_name' FROM subjects s
    UNION ALL SELECT to_jsonb(q) - 'search_text' FROM questions q ORDER BY 1`
  const before = await rest()
  await db.$disconnect()

  migrate((name) => name === NEW)

  expect(await rest()).toEqual(before)
  expect(await db.$queryRaw`SELECT search_name FROM users ORDER BY search_name COLLATE "C"`).toEqual([
    { search_name: 'احمد مصطفي' }, { search_name: 'ايه' },
  ])
  expect(await db.$queryRaw`SELECT search_name FROM subjects`).toEqual([{ search_name: 'السيره' }])
  expect(await db.$queryRaw`SELECT search_text FROM questions`).toEqual([{ search_text: 'ما حكم الصلاه\nسنه\nعلي\n\nرايد' }])
})
