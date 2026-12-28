import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runChange } from '@/lib/academics/change'
import { createSubject } from '@/lib/academics/structure'
import { createAccount, deactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { AUDITED_TABLES, auditProbeFindings, installAuditProbe, markSiteTransactions, SITE_NAME } from './setup/audit-probe'
import { execute, withClient } from './setup/cluster'
import { createUser, newPerson } from './setup/people'
import { dropDatabase, recreateDatabase, templateDatabase, testDatabase } from './setup/test-db'

// Other tests trust this probe (TEST_AUDIT_PROBE=1 and built-clean-records.test.ts), so it must find what is wrong

/** Its own database for what is wrong on purpose: with TEST_AUDIT_PROBE=1 the database of the file must stay clean */
const WRONG = `${testDatabase().url}_wrong`
const hasProbe = async (url: string) =>
  (await withClient(url, (c) => c.$queryRaw<{ has: boolean }[]>`SELECT to_regnamespace('probe') IS NOT NULL AS has`))[0].has
const noted = (url: string) =>
  withClient(url, (c) => c.$queryRaw<{ tbl: string; op: string }[]>`SELECT tbl, op FROM probe.changes ORDER BY tbl, op`)

beforeAll(async () => {
  await recreateDatabase(WRONG, templateDatabase().url)
  for (const url of [testDatabase().url, WRONG]) if (!(await hasProbe(url))) await installAuditProbe(url)
  if (!process.env.TEST_AUDIT_PROBE) markSiteTransactions()
})
afterAll(() => dropDatabase(WRONG))

describe('the transactions of the site in the test process', () => {
  it('notes a change that code in src/ saves, and finds nothing wrong when it has its audit entry', async () => {
    const admin = await createUser(newPerson(), { role: 'ADMIN' })
    const person = newPerson()
    const acting = { id: admin.id, ipAddress: '10.1.1.1' }
    expect(await createAccount(acting, { fullName: 'سعاد', ...person, role: 'STUDENT' })).toMatchObject({ success: true })
    const { id } = await db.user.findFirstOrThrow({ where: { fullName: 'سعاد' } })
    expect(await deactivateAccount(acting, id)).toMatchObject({ success: true })

    expect(await noted(testDatabase().url)).toEqual(expect.arrayContaining([
      { tbl: 'audit_logs', op: 'INSERT' }, { tbl: 'users', op: 'INSERT' }, { tbl: 'users', op: 'UPDATE' },
    ]))
    expect(await auditProbeFindings(testDatabase().url)).toEqual([])
  })

  it('does not note what the test itself saves: with or without a transaction, or through runChange() to prepare its data', async () => {
    const before = await noted(testDatabase().url)
    await db.subject.create({ data: { name: 'مادة الاختبار' } })
    await db.$transaction((tx) => tx.subject.create({ data: { name: 'مادة أخرى' } }))
    const admin = await createUser(newPerson(), { role: 'ADMIN' })
    const ctx = { actor: { id: admin.id, role: 'ADMIN' as const }, ipAddress: null, clock: () => new Date() }
    const own = await runChange(ctx, async (c) => {
      await c.tx.subject.create({ data: { name: 'مادة ثالثة' } })
      return { success: true, data: null }
    }, null)
    expect(own).toEqual({ success: true, data: null })
    expect(await noted(testDatabase().url)).toEqual(before)

    // The same runChange(), called by an operation of the site
    expect(await createSubject(ctx, { name: 'مادة رابعة' })).toMatchObject({ success: true })
    expect(await noted(testDatabase().url)).toEqual(expect.arrayContaining([{ tbl: 'subjects', op: 'INSERT' }]))
    expect(await auditProbeFindings(testDatabase().url)).toEqual([])
  })
})

describe('what the probe finds', () => {
  const SITE = `SELECT set_config('probe.site', '1', true)`
  const USER = `INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    VALUES (gen_random_uuid(), 'x', '0599000001', md5(random()::text), '0001', 'STUDENT', now())`
  const ENTRY = `INSERT INTO audit_logs (id, action, details) VALUES (gen_random_uuid(), 'test', '{}')`
  /** One transaction: a DO block is one statement */
  const transaction = (...steps: string[]) => execute(WRONG, `DO $do$ BEGIN ${steps.map((s) => `PERFORM 1; ${s};`).join(' ')} END $do$`)
  const findings = async () => (await auditProbeFindings(WRONG)).map(({ problem, table, change, transactions }) => `${problem}: ${table} ${change} ${transactions}`)

  it('nothing, when the site saved a change with its entry', async () => {
    await transaction(SITE.replace('SELECT', 'PERFORM'), USER, ENTRY)
    expect(await findings()).toEqual([])
  })

  it('nothing, when only a time that the site sets itself changed', async () => {
    await transaction(SITE.replace('SELECT', 'PERFORM'), `UPDATE users SET updated_at = now() + interval '1 hour'`)
    expect(await findings()).toEqual([])
  })

  it('nothing, when the change is not from the site', async () => {
    await transaction(USER)
    expect(await findings()).toEqual([])
  })

  it('a change without an entry, an entry without a change, and a change by the connection of the built site', async () => {
    await transaction(SITE.replace('SELECT', 'PERFORM'), USER)
    await transaction(SITE.replace('SELECT', 'PERFORM'), `UPDATE users SET full_name = 'y'`)
    await transaction(SITE.replace('SELECT', 'PERFORM'), ENTRY)
    await withClient(`${WRONG}?application_name=${SITE_NAME}`, (site) => site.$executeRawUnsafe(`UPDATE users SET deactivated_at = now()`))
    expect(await findings()).toEqual([
      'entry without a change: audit_logs test 1', 'no audit entry: users INSERT 1', 'no audit entry: users UPDATE 2',
    ])
  })
})

it('checks every table with history: a new table is in one of the two lists', async () => {
  const UNCHECKED = [
    '_prisma_migrations', 'audit_logs', 'sessions', 'login_attempts', 'rate_limit_locks', 'import_previews', 'book_uploads',
    'book_upload_parts', 'reading_positions', 'practice_exams', 'practice_questions', 'exam_attempts', 'exam_answers',
    'exam_intro_answers', 'site_state', 'backup_notes',
  ]
  const tables = await db.$queryRaw<{ name: string }[]>`
    SELECT relname AS name FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`
  expect(tables.map(({ name }) => name).sort()).toEqual([...AUDITED_TABLES, ...UNCHECKED].sort())
})
