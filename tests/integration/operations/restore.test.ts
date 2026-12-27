import { clearCookies, redirectOf } from '../setup/next-mocks'
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateIdentity } from 'age-encryption'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import { restoreBackup } from '@/lib/backup'
import { deployDatabase } from '@/lib/operations/deploy-database'
import { db } from '@/lib/db'
import { secretCheckValue } from '@/lib/operations/secret-check'
import { execute, ROLES } from '../setup/cluster'
import { comeFrom, createUser, formData, newPerson, type Person } from '../setup/people'
import { runScript } from '../setup/run-script'
import {
  backup, cluster, expectNoSecret, filesIn, keyFile, newDatabase, newFolder, query, readJson, replaceProgram, SITE, type Changes,
} from './backup-world'

let root: string
let file: string
let key: string
let admin: Person
let target: string
let count = 0
let undo: (() => void) | undefined

async function logIn(person: Person) {
  clearCookies()
  comeFrom(person.ipAddress)
  return redirectOf(() => loginUser(null, formData({ phoneNumber: person.phoneNumber, idNumber: person.idNumber })))
}

beforeAll(async () => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  admin = newPerson()
  await createUser(admin, { role: 'ADMIN' })
  expect(await logIn(admin)).toBe('/admin/dashboard')
  await db.auditLog.create({ data: { action: 'login_failed', details: {} } })
  await execute(cluster.url('owner', SITE), `
    INSERT INTO login_attempts (id, phone_number, id_number_hmac, successful)
    SELECT gen_random_uuid(), 'x', md5(random()::text) || md5(random()::text), false FROM generate_series(1, 5000)`)
  await db.siteState.create({ data: { name: 'secret_check', value: secretCheckValue(), updatedAt: new Date() } })
  root = newFolder()
  expect((await backup(root)).problem).toBeNull()
  file = join(root, filesIn(root).find((name) => /^hourly\/.*\.age$/.test(name))!)
  key = keyFile()
})
beforeEach(async () => {
  target = `restored_${(count += 1)}`
  await newDatabase(target)
})
afterEach(() => {
  undo?.()
  undo = undefined
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await db.$disconnect()
})

const envOf = (changes: Changes = {}): Changes => ({
  OWNER_DATABASE_URL: cluster.url('owner', target),
  // Still the real site, as in a rehearsal
  DATABASE_URL: cluster.url('app', SITE),
  BACKUP_DATABASE_URL: cluster.url('backup', SITE),
  ...changes,
})
type Try = { backup?: string; key?: string; env?: Changes; type?: string | null; whileAsked?: () => Promise<unknown> }
async function restore({ backup = file, key: keyPath = key, env, type = target, whileAsked }: Try = {}) {
  const lines: string[] = []
  const questions: string[] = []
  const problem = await restoreBackup({ backup, key: keyPath }, envOf(env), {
    say: (line) => lines.push(line),
    ask: async (prompt) => {
      questions.push(prompt)
      await whileAsked?.()
      return type
    },
  })
  expectNoSecret([...lines, ...questions, problem].join('\n'))
  return { problem, lines, questions }
}
const relations = async (database = target) =>
  (await query('boss', `SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace`, database)).length

describe('npm run restore', () => {
  it('brings back every row, trigger and right, and ends the sessions', async () => {
    const { problem, lines, questions } = await restore()
    expect(problem).toBeNull()
    expect(questions).toEqual(['Type the name of the database to restore the backup into it: '])
    expect(lines).toContain(`   Database: ${target} (empty)`)
    expect(lines.join('\n')).toMatch(/ 0 tables differ\n/)
    expect(lines.join('\n')).toMatch(/Lost is everything that was saved after \d{4}-\d\d-\d\d \d\d:\d\d UTC: submitted exams, attendance, grades\./)

    // Every row of every table, except the two that the restore changes, and the notes that the backup made after its dump
    const tables = (await query<{ name: string }>('boss', `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).map(({ name }) => name)
    for (const name of tables.filter((name) => !['sessions', 'audit_logs', 'backup_notes'].includes(name))) {
      const sum = `SELECT count(*)::int AS rows, md5(string_agg(t::text, '|' ORDER BY t::text)) AS sum FROM ${name} t`
      expect(await query('boss', sum, target), name).toEqual(await query('boss', sum))
    }
    for (const list of [
      // PostgreSQL writes a OR b OR c with other brackets after it read its own text again
      `SELECT tgrelid::regclass::text AS place, tgname, tgenabled::text, translate(pg_get_triggerdef(oid), '()', '') AS what FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`,
      `SELECT conrelid::regclass::text AS place, conname, translate(pg_get_constraintdef(oid), '()', '') AS what FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2`,
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1`,
      `SELECT proname, prosrc, proconfig::text FROM pg_proc WHERE pronamespace = 'public'::regnamespace ORDER BY 1`,
      // The rights of the site and of the backup, as `npm run db:deploy` sets them
      `SELECT relname::text, role, string_agg(privilege, ' ' ORDER BY privilege) AS rights
       FROM pg_class, unnest(ARRAY['${ROLES.app}', '${ROLES.backup}']) AS role, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS privilege
       WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND has_table_privilege(role, oid, privilege) GROUP BY 1, 2 ORDER BY 1, 2`,
      `SELECT relname::text, pg_get_userbyid(relowner)::text AS owner FROM pg_class WHERE relnamespace = 'public'::regnamespace ORDER BY 1`,
    ]) {
      const before = await query('boss', list)
      expect(before.length).toBeGreaterThan(5)
      expect(await query('boss', list, target)).toEqual(before)
    }

    expect(await query('boss', 'SELECT count(*)::int AS n FROM sessions')).toEqual([{ n: 1 }])
    expect(await query('boss', 'SELECT count(*)::int AS n FROM sessions', target)).toEqual([{ n: 0 }])
    const entries = await query('boss', `SELECT user_id, action, details, ip_address, abs(extract(epoch FROM now() - created_at)) < 60 AS recent FROM audit_logs WHERE action = 'database_restored'`, target)
    expect(entries).toEqual([{
      user_id: null, action: 'database_restored', ip_address: null, recent: true,
      details: { backup: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d-]+Z$/), differentTables: 0 },
    }])
  })

  it('says when HMAC_SECRET is not the one of the backup, for example from the .env of a developer', async () => {
    const NOTICE = 'HMAC_SECRET is not the one of this backup'
    const HMAC_SECRET = 'of-development-'.padEnd(40, 'z')
    const other = await restore({ env: { HMAC_SECRET } })
    expect(other.problem).toBeNull()
    expect(other.lines.join('\n')).toContain(NOTICE)
    expect(other.lines.join('\n')).not.toContain(HMAC_SECRET)
    for (const secret of [process.env.HMAC_SECRET, undefined]) {
      target = `restored_${(count += 1)}`
      await newDatabase(target)
      expect((await restore({ env: { HMAC_SECRET: secret } })).lines.join('\n')).not.toContain(NOTICE)
    }
  })

  it('protects the audit log as before, and a login works', async () => {
    expect((await restore()).problem).toBeNull()
    await expect(query('app', 'DELETE FROM audit_logs', target)).rejects.toThrow('permission denied')
    await expect(query('app', 'CREATE TABLE x ()', target)).rejects.toThrow('permission denied')
    await expect(query('owner', 'DELETE FROM audit_logs', target)).rejects.toThrow(/audit/i)
    await expect(query('owner', `UPDATE audit_logs SET action = 'x'`, target)).rejects.toThrow(/audit/i)

    // The next step of the guide finds nothing to do
    const said: string[] = []
    const env = { PATH: process.env.PATH, ...envOf({ DATABASE_URL: cluster.url('app', target), BACKUP_DATABASE_URL: cluster.url('backup', target) }) }
    expect(await deployDatabase(env, { say: (line) => said.push(line) })).toBeNull()
    expect(said).toContain('   nothing new')

    // The site itself, with the restored database under its old name
    await db.$disconnect()
    const rename = (from: string, to: string) => execute(cluster.url('owner', 'postgres'), `ALTER DATABASE ${from} RENAME TO ${to}`)
    await rename(SITE, 'broken')
    await rename(target, SITE)
    try {
      expect(await db.auditLog.count({ where: { action: 'database_restored' } })).toBe(1)
      expect(await logIn(admin)).toBe('/admin/dashboard')
      expect(await logIn({ ...admin, idNumber: newPerson().idNumber })).toBeNull()
    } finally {
      await db.$disconnect()
      await rename(SITE, target)
      await rename('broken', SITE)
    }
  })

  it('changes nothing in a database that has a table, and does not even ask', async () => {
    await execute(cluster.url('owner', target), 'CREATE TABLE only_one (id int)')
    const { problem, questions } = await restore()
    expect(problem).toBe('Not restored. Failed in step "3. The database": this database is not empty. Nothing was changed. Create a new empty one')
    expect(questions).toEqual([])
    expect(await relations()).toBe(1)

    // The real site, by mistake
    const before = await query('boss', 'SELECT (SELECT count(*) FROM audit_logs)::int AS entries, (SELECT count(*) FROM sessions)::int AS sessions')
    const real = await restore({ env: { OWNER_DATABASE_URL: cluster.url('owner', SITE) }, type: SITE })
    expect(real.problem).toContain('this database is not empty')
    expect(await query('boss', 'SELECT (SELECT count(*) FROM audit_logs)::int AS entries, (SELECT count(*) FROM sessions)::int AS sessions')).toEqual(before)
  })

  it('notices a table that was made while it asked', async () => {
    const { problem } = await restore({ whileAsked: () => execute(cluster.url('owner', target), 'CREATE TABLE new_one (id int)') })
    expect(problem).toContain('this database is not empty')
    expect(await relations()).toBe(1)
  })

  it.each([[null], [''], ['restored'], [SITE], ['yes']])('stops when the typed name is %j', async (type) => {
    expect((await restore({ type })).problem).toContain('another name was typed. Nothing was changed')
    expect(await relations()).toBe(0)
  })

  it('refuses a file that is damaged, cut off, changed or for another key, before it asks', async () => {
    const good = readFileSync(file)
    const changed = (at: number) => {
      const bytes = Buffer.from(good)
      bytes[at] ^= 1
      return bytes
    }
    const bad: [string, Buffer, string][] = [
      ['half', good.subarray(0, good.length / 2), 'the file is damaged or cut off'],
      ['20 bytes less', good.subarray(0, -20), 'the file is damaged or cut off'],
      ['one byte less', good.subarray(0, -1), 'the file is damaged or cut off'],
      // Exactly between two of the encrypted parts of 64 KB: only the end is missing
      ['only whole parts', good.subarray(0, good.length - ((good.length - headerLength(good)) % 65552)), 'the file is damaged or cut off'],
      ['one more byte', Buffer.concat([good, Buffer.from([0])]), 'the file is damaged or cut off'],
      ['a changed byte', changed(200_000), 'the file is damaged or cut off'],
      ['a changed byte at the end', changed(good.length - 1), 'the file is damaged or cut off'],
      ['a changed head', changed(60), 'the file'],
      ['nothing', Buffer.alloc(0), 'the file is damaged or cut off'],
      ['not encrypted', Buffer.from('PGDMP'.repeat(1000)), 'the file is damaged or cut off'],
    ]
    const path = join(root, 'bad.dump.age')
    for (const [name, bytes, reason] of bad) {
      writeFileSync(path, bytes)
      const { problem, questions } = await restore({ backup: path })
      expect(problem, name).toContain(`Not restored. Failed in step "2. The file of the backup": ${reason}`)
      expect(questions).toEqual([])
    }
    rmSync(path)
    const other = keyFile(await generateIdentity())
    expect((await restore({ key: other })).problem).toContain('the file was encrypted for another key')
    expect((await restore({ backup: join(root, 'nothing') })).problem).toContain('the encrypted file cannot be read: ENOENT')
    // Somebody types the key itself. It must not come back in the error
    const typed = await generateIdentity()
    expect((await restore({ key: typed })).problem).toMatch(/the file of the private key cannot be read: \w+$/)
    const empty = keyFile('')
    expect((await restore({ key: empty })).problem).toContain('has no key of age')
    expect(await relations()).toBe(0)
  })

  it('leaves the database empty when the file breaks between the check and the restore', async () => {
    const path = join(root, 'later.dump.age')
    copyFileSync(file, path)
    const good = readFileSync(file)
    const { problem } = await restore({ backup: path, whileAsked: async () => writeFileSync(path, good.subarray(0, -20)) })
    expect(problem).toBe('Not restored. Failed in step "4. Restore": the file is damaged or cut off')
    await vi.waitFor(async () => expect(await query('boss', `SELECT 1 FROM pg_stat_activity WHERE datname = '${target}' AND application_name = 'pg_restore'`)).toEqual([]))
    expect(await relations()).toBe(0)
    rmSync(path)
  })

  it.each([
    ['stops', 'head -c 300000 | "$REAL" "$@"', /pg_restore ended with code 1/],
    ['is killed', 'head -c 300000 >/dev/null; kill -9 $$', /pg_restore ended with SIGKILL/],
    ['is too old', 'echo "pg_restore: error: unsupported version (1.99) in file header" >&2; exit 1', /pg_restore is older than the pg_dump/],
    ['fails with values in its message', 'echo "Key (phone_number)=(0599123456) exists" >&2; exit 1', /pg_restore ended with code 1$/],
  ])('leaves the database empty when pg_restore %s', async (_, script, reason) => {
    undo = replaceProgram('pg_restore', script)
    const { problem } = await restore()
    expect(problem).toMatch(reason)
    expect(problem).not.toContain('0599')
    expect(await relations()).toBe(0)
  })

  it('is all or nothing also when a table cannot be made', async () => {
    // Not a table, so the check does not see it. The type with the same name stops pg_restore
    await execute(cluster.url('owner', target), `CREATE TYPE "Role" AS ENUM ('X')`)
    expect((await restore()).problem).toContain('pg_restore ended with code 1 at CREATE TYPE public."Role"')
    expect(await relations()).toBe(0)
  })

  it('says what differs, and still finishes', async () => {
    const copy = join(newFolder(), '..', '2026-01-02T03-04-05-678Z.dump.age')
    copyFileSync(file, copy)
    const list = readJson(root, `${file.slice(root.length + 1).replace('.dump.age', '')}.json`)
    writeFileSync(copy.replace('.dump.age', '.json'), JSON.stringify({ counts: { ...list.counts, login_attempts: 7, gone: 3, '\u001b[2J bad': 1 } }))
    const { problem, lines } = await restore({ backup: copy })
    expect(problem).toBe('The database is restored, but 3 tables have another number of rows. See the list above.')
    expect(lines).toContain(`   login_attempts: 7 in the backup, ${list.counts.login_attempts} now`)
    expect(lines).toContain('   gone: 3 in the backup, no table now')
    expect(lines).toContain('   another table: 1 in the backup, no table now')
    expect(await query('boss', `SELECT details FROM audit_logs WHERE action = 'database_restored'`, target))
      .toEqual([{ details: { backup: '2026-01-02T03-04-05-678Z', differentTables: 3 } }])

    writeFileSync(copy.replace('.dump.age', '.json'), '{')
    expect((await restore({ backup: copy })).problem).toContain('the .json file of the backup is damaged')
  })

  it('restores without the list of rows, but says so', async () => {
    const copy = `${newFolder()}.dump.age`
    copyFileSync(file, copy)
    const { problem, lines } = await restore({ backup: copy })
    expect(lines.join('\n')).toContain('the rows cannot be compared')
    expect(problem).toContain('The database is restored, but the rows were not compared')
    expect(await query('boss', `SELECT details FROM audit_logs WHERE action = 'database_restored'`, target))
      .toEqual([{ details: { backup: null, differentTables: null } }])
  })

  it('refuses wrong addresses', async () => {
    const wrong: [Changes, string][] = [
      [{ OWNER_DATABASE_URL: '' }, 'OWNER_DATABASE_URL is missing'],
      [{ DATABASE_URL: undefined }, 'DATABASE_URL is missing'],
      [{ OWNER_DATABASE_URL: cluster.url('app', target) }, 'three different roles'],
      [{ BACKUP_DATABASE_URL: cluster.url('backup', SITE).replace(ROLES.backup, 'nobody') }, 'the role of BACKUP_DATABASE_URL does not exist'],
      [{ OWNER_DATABASE_URL: cluster.url('owner', target).replace(/:[0-9a-f]+@/, ':wrong@') }, 'OWNER_DATABASE_URL does not work: 28P01'],
      [{ OWNER_DATABASE_URL: cluster.url('owner', 'nowhere') }, 'OWNER_DATABASE_URL does not work'],
      // The public key is on the server, so a thief can make a false backup. Its SQL runs as this role
      [{ OWNER_DATABASE_URL: cluster.url('boss', target) }, 'must not be a superuser'],
    ]
    for (const [env, reason] of wrong) expect((await restore({ env })).problem).toContain(reason)
    await execute(cluster.url('boss', target), `GRANT pg_execute_server_program TO ${ROLES.owner}`)
    try {
      expect((await restore()).problem).toContain('must not be a superuser')
    } finally {
      await execute(cluster.url('boss', target), `REVOKE pg_execute_server_program FROM ${ROLES.owner}`)
    }
    expect(await relations()).toBe(0)
  })

  it('has no address or password in the list of processes', async () => {
    const seen = newFolder()
    undo = replaceProgram('pg_restore', `ps -ww -o args= -p $$,$PPID > "${seen}"; exec "$REAL" "$@"`)
    const good = await runScript('restore', { env: envOf({ PATH: process.env.PATH }), args: [file, key], input: `${target}\n` })
    expect(good.status).toBe(0)
    const processes = readFileSync(seen, 'utf8')
    expect(processes).toMatch(/restore\.ts[^]*--single-transaction|--single-transaction[^]*restore\.ts/)
    expectNoSecret(processes)
  })

  it('works as a command that asks in the terminal', async () => {
    const args = [file, key]
    expect(await runScript('restore', { env: envOf(), args: [file] })).toMatchObject({ status: 1, stderr: 'Use: npm run restore -- <file.dump.age> <file with the private key>\n' })
    const wrong = await runScript('restore', { env: envOf(), args, input: 'other\n' })
    expect(wrong.status).toBe(1)
    expect(wrong.stderr).toContain('another name was typed')
    const none = await runScript('restore', { env: envOf(), args, input: '' })
    expect(none.status).toBe(1)
    expect(await relations()).toBe(0)
    const good = await runScript('restore', { env: envOf(), args, input: `${target}\n` })
    expect(good).toMatchObject({ status: 0, stderr: 'Type the name of the database to restore the backup into it: ' })
    for (const { stdout, stderr } of [wrong, none, good]) expectNoSecret(stdout + stderr)
    expect(await query('boss', 'SELECT count(*)::int AS n FROM users', target)).toEqual([{ n: 1 }])
  })
})

/** Until the line with the MAC, and the 16 bytes after it */
function headerLength(bytes: Buffer): number {
  return bytes.indexOf('\n', bytes.indexOf('\n--- ') + 1) + 1 + 16
}
