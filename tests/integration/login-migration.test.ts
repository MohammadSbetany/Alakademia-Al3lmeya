import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { runScript } from './setup/run-script'
import { giveSiteRights } from './setup/cluster'
import { ownerDb as db } from './setup/owner-db' // Before the last migration, the app role has no rights
import { recreateDatabase, testDatabase } from './setup/test-db'

// The migration on a database that is already in use, with the data of the login with passwords

const root = join(import.meta.dirname, '../..')
const NEW = '20261227050000_login_without_password'
const folder = mkdtempSync(join(tmpdir(), 'alakademia-migration-'))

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

const isOlder = (name: string) => name < NEW || name === 'migration_lock.toml'

const TABLES = ['users', 'sessions', 'login_attempts', 'rate_limit_locks', 'audit_logs']
/** Every row as JSON, without the columns that the migration drops */
const rows = () =>
  Promise.all(
    TABLES.map((table) =>
      db.$queryRaw`
        SELECT to_jsonb(t) - 'password_hash' - 'attempt_type' AS row
        FROM ${Prisma.raw(table)} t ORDER BY id`
    )
  )
const columns = async (table: string) =>
  (await db.$queryRaw<{ name: string }[]>`
    SELECT column_name AS name FROM information_schema.columns WHERE table_name = ${table}`).map(({ name }) => name)

beforeAll(async () => {
  cpSync(join(root, 'prisma/schema.prisma'), join(folder, 'prisma/schema.prisma'))
  cpSync(join(root, 'prisma.config.ts'), join(folder, 'prisma.config.ts'))
  writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  await db.$disconnect()
  await recreateDatabase(testDatabase().url)
  migrate(isOlder)
}, 30_000)

afterAll(() => rmSync(folder, { recursive: true }))

it('keeps users, sessions, attempts, locks and audit entries, and drops the rest', async () => {
  expect(await columns('users')).toContain('password_hash')
  await db.$executeRaw`
    INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, password_hash, role, updated_at, deactivated_at)
    SELECT gen_random_uuid(), 'مستخدم ' || i, '05900000' || (10 + i % 7), md5(i::text), '0000',
      CASE WHEN i % 3 > 0 THEN 'a hash' END, (ARRAY['ADMIN', 'TEACHER', 'STUDENT'])[1 + i % 3]::"Role",
      now(), CASE WHEN i % 5 = 0 THEN now() END
    FROM generate_series(1, 30) i`
  await db.$executeRaw`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, remember_me)
    SELECT gen_random_uuid(), id, md5(id::text), now() + interval '1 day', role = 'ADMIN' FROM users WHERE deactivated_at IS NULL`
  await db.$executeRaw`
    INSERT INTO activation_codes (id, user_id, code_hash, expires_at, used_at)
    SELECT gen_random_uuid(), id, 'a hash', now(), CASE WHEN password_hash IS NOT NULL THEN now() END FROM users`
  await db.$executeRaw`
    INSERT INTO login_attempts (id, phone_number, id_number_hmac, ip_address, successful, attempt_type)
    SELECT gen_random_uuid(), '0590000010', md5(i::text), '10.0.0.1', (ARRAY[true, false, NULL])[1 + i % 3],
      (ARRAY['login', 'activation'])[1 + i % 2]
    FROM generate_series(1, 40) i`
  await db.$executeRaw`
    INSERT INTO rate_limit_locks (id, identifier, locked_until) VALUES (gen_random_uuid(), 'phone:0590000010', now())`
  await db.$executeRaw`
    INSERT INTO audit_logs (id, user_id, action, details, ip_address)
    SELECT gen_random_uuid(), u.id, a.action, a.details::jsonb, '10.0.0.1'
    FROM users u, (VALUES ('password_set', '{}'), ('password_reset', '{"accountId": "x"}'),
      ('login_failed', '{"attemptType": "activation"}')) a (action, details)`
  const before = await rows()
  expect(before.map((table) => (table as unknown[]).length)).toEqual([30, 24, 40, 1, 90])

  await db.$disconnect()
  migrate((name) => name === NEW)

  expect(await rows()).toEqual(before)
  expect(await columns('users')).not.toContain('password_hash')
  expect(await columns('login_attempts')).not.toContain('attempt_type')
  expect(await columns('activation_codes')).toEqual([])
  // Prisma can read what is left, with the old actions
  expect(await db.auditLog.count({ where: { action: { in: ['password_set', 'password_reset'] } } })).toBe(60)
  expect(await db.session.count({ where: { user: { deactivatedAt: null } } })).toBe(24)
})

it('keeps the audit log protected, and makes the index for the ID number', async () => {
  const BLOCKED = 'Audit logs cannot be modified or deleted'
  await expect(db.$executeRaw`UPDATE audit_logs SET action = 'x'`).rejects.toThrow(BLOCKED)
  await expect(db.$executeRaw`DELETE FROM audit_logs`).rejects.toThrow(BLOCKED)
  const indexes = await db.$queryRaw<{ indexdef: string }[]>`SELECT indexdef FROM pg_indexes WHERE tablename = 'login_attempts'`
  expect(indexes.filter(({ indexdef }) => indexdef.includes('(id_number_hmac, attempted_at)'))).toHaveLength(1)
})

it('is ready for new accounts, after all later migrations', async () => {
  await db.$disconnect()
  migrate(() => true)
  if (process.env.TEST_SITE_DATABASE_URL) await giveSiteRights(testDatabase().url)
  expect(await runScript('seed:dev')).toMatchObject({ status: 0, stderr: '' })
  // 30 from before, and the 18 of the seed
  expect(await db.user.count()).toBe(48)
})
