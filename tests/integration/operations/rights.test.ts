import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execute, giveSiteRights, ROLES, startCluster, withClient, type Cluster, type RoleName } from '../setup/cluster'
import { migrate } from '../setup/migrate'

const READ = 'SELECT'
const ADD = 'SELECT INSERT'
const CHANGE = 'SELECT INSERT UPDATE'
const REMOVE = 'SELECT INSERT UPDATE DELETE'

/**
 * What the site may do with each table. A new table fails this test until somebody decided:
 * ADD for history that never changes, CHANGE for the rest, and REMOVE only when the site really deletes rows of it
 */
const APP_RIGHTS: Record<string, string> = {
  _prisma_migrations: READ,
  academic_years: REMOVE, // As classes and subjects: only while no row points to it. The trigger refuse_delete checks it
  answer_keys: ADD,
  attendance: CHANGE,
  attendance_values: ADD,
  audit_logs: ADD,
  backup_notes: READ,
  book_editions: CHANGE,
  book_files: ADD,
  book_upload_parts: CHANGE,
  book_uploads: REMOVE,
  class_memberships: CHANGE,
  class_subjects: CHANGE,
  classes: REMOVE,
  enrollment_moves: ADD,
  enrollments: CHANGE,
  entered_grades: ADD,
  exam_answers: CHANGE,
  exam_attempts: CHANGE,
  exam_intro_answers: ADD,
  exam_intro_questions: REMOVE,
  exam_makeups: CHANGE,
  exam_questions: CHANGE,
  exam_result_decisions: ADD,
  exams: CHANGE,
  grade_releases: CHANGE,
  import_previews: REMOVE,
  lectures: CHANGE,
  login_attempts: REMOVE,
  makeup_requests: CHANGE,
  offerings: CHANGE,
  practice_exams: CHANGE,
  practice_questions: CHANGE,
  question_imports: ADD,
  question_reports: CHANGE,
  question_versions: ADD,
  questions: CHANGE,
  rate_limit_locks: REMOVE,
  reading_positions: CHANGE,
  required_hizb: CHANGE,
  semester_recitation_changes: ADD,
  semester_recitations: CHANGE,
  sessions: REMOVE,
  site_state: CHANGE,
  student_actions: ADD,
  subjects: REMOVE,
  teacher_assignments: CHANGE,
  users: CHANGE,
  year3_recitation_changes: ADD,
  year3_recitations: CHANGE,
}
const BACKUP_RIGHTS = Object.fromEntries(
  Object.keys(APP_RIGHTS).map((table) => [table, table === 'backup_notes' ? CHANGE : READ])
)

let cluster: Cluster
beforeAll(async () => { cluster = await startCluster() })
afterAll(() => cluster?.stop())

const DATABASE = 'site'
const setRights = (database: string) => giveSiteRights(cluster.url('owner', database))

/** What a role can really do with each table, view and sequence, also through PUBLIC or another role */
async function readRights(role: 'app' | 'backup', database = DATABASE): Promise<Record<string, string>> {
  const rows = await withClient(cluster.url('boss', database), (boss) => boss.$queryRaw<{ name: string; rights: string }[]>`
    SELECT c.relname::text AS name, coalesce((
      SELECT string_agg(p.name, ' ' ORDER BY p.place)
      FROM unnest('{SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER}'::text[]) WITH ORDINALITY AS p (name, place)
      WHERE CASE WHEN p.name IN ('DELETE', 'TRUNCATE', 'TRIGGER') THEN has_table_privilege(${ROLES[role]}, c.oid, p.name)
        ELSE has_any_column_privilege(${ROLES[role]}, c.oid, p.name) END -- Also true for a right to the whole table
    ), '') AS rights
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind NOT IN ('i', 'I', 't', 'c')`)
  return Object.fromEntries(rows.map(({ name, rights }) => [name, rights]))
}

describe('the rights in the database', () => {
  beforeAll(async () => {
    await execute(cluster.url('owner', 'postgres'), `CREATE DATABASE ${DATABASE}`)
    // As in a database that was made by an old version of PostgreSQL, or where somebody helped with a GRANT
    await execute(cluster.url('boss', DATABASE), 'GRANT CREATE ON SCHEMA public TO PUBLIC')
    migrate(cluster.url('owner', DATABASE))
    await execute(cluster.url('owner', DATABASE), `GRANT ALL ON users, audit_logs TO PUBLIC, ${ROLES.app}`)
    await execute(cluster.url('owner', DATABASE), `GRANT UPDATE (details) ON audit_logs TO ${ROLES.app}`)
    await setRights(DATABASE)
  })

  it('are exactly the designed ones for the app', async () => {
    expect(await readRights('app')).toEqual(APP_RIGHTS)
  })

  it('are exactly the designed ones for the backup', async () => {
    expect(await readRights('backup')).toEqual(BACKUP_RIGHTS)
  })

  it('stay the same when the function runs again', async () => {
    await setRights(DATABASE)
    expect(await readRights('app')).toEqual(APP_RIGHTS)
    expect(await readRights('backup')).toEqual(BACKUP_RIGHTS)
  })

  it('no role of the site is a superuser, can make roles or belongs to another role, and only the owner has tables', async () => {
    const roles = await withClient(cluster.url('boss', DATABASE), (boss) => boss.$queryRaw`
      SELECT rolname::text AS name, rolsuper OR rolcreaterole OR rolreplication OR rolbypassrls AS strong,
        EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) AS member,
        (SELECT count(*)::int FROM pg_class WHERE relowner = r.oid) > 0 AS owns
      FROM pg_roles r WHERE rolname LIKE 'alakademia%' ORDER BY rolname`)
    expect(roles).toEqual([
      { name: ROLES.app, strong: false, member: false, owns: false },
      { name: ROLES.backup, strong: false, member: false, owns: false },
      { name: ROLES.owner, strong: false, member: false, owns: true },
    ])
  })

  it('a new table is in the list only after a decision, and the app cannot delete from it', async () => {
    const owner = cluster.url('owner', DATABASE)
    await execute(owner, 'CREATE TABLE new_things (id int)')
    try {
      expect((await readRights('app')).new_things).toBe('')
      await setRights(DATABASE)
      const rights = await readRights('app')
      expect(rights).not.toEqual(APP_RIGHTS)
      expect(rights).toEqual({ ...APP_RIGHTS, new_things: CHANGE })
    } finally {
      await execute(owner, 'DROP TABLE new_things')
    }
  })
})

const DENIED = /permission denied|must be owner|not permitted|must be superuser/

describe('PostgreSQL refuses', () => {
  const USER = `INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    VALUES (gen_random_uuid(), 'x', '0590000000', 'x', '0000', 'ADMIN', now())`

  beforeAll(async () => {
    const app = cluster.url('app', DATABASE)
    await execute(app, USER)
    await execute(app, `INSERT INTO audit_logs (id, action, details) VALUES (gen_random_uuid(), 'test', '{}')`)
  })

  it.each<[RoleName, string]>([
    ['app', 'CREATE TABLE own (id int)'],
    ['app', 'CREATE TEMPORARY TABLE exam_attempts (id int)'],
    ['app', 'CREATE SCHEMA own'],
    ['app', 'CREATE DATABASE own'],
    ['app', 'CREATE ROLE own'],
    ['app', 'CREATE FUNCTION public.own() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$'],
    ['app', 'CREATE OR REPLACE FUNCTION refuse_history_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$'],
    ['app', 'CREATE OR REPLACE FUNCTION fold_text(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT value $$'],
    ['app', 'CREATE TRIGGER own BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION refuse_history_change()'],
    ['app', 'ALTER TABLE users ADD COLUMN own int'],
    ['app', 'ALTER TABLE audit_logs DISABLE TRIGGER ALL'],
    ['app', 'ALTER TABLE exam_attempts DISABLE TRIGGER refuse_delete'],
    ['app', 'DROP TRIGGER prevent_audit_delete ON audit_logs'],
    ['app', 'DROP TABLE site_state'],
    ['app', 'TRUNCATE sessions'],
    ['app', 'TRUNCATE users CASCADE'],
    ['app', "SET session_replication_role = 'replica'"],
    ['app', `SET ROLE ${ROLES.owner}`],
    ['app', `ALTER ROLE ${ROLES.app} SUPERUSER`],
    ['app', `SELECT set_site_rights('${ROLES.backup}', 'postgres')`],
    ['app', "COPY users TO '/tmp/own'"],
    ['app', 'UPDATE audit_logs SET action = action'],
    ['app', 'DELETE FROM audit_logs'],
    ['app', 'SELECT 1 FROM audit_logs FOR UPDATE'],
    ['app', 'DELETE FROM users'],
    ['app', 'DELETE FROM exam_attempts'],
    ['app', 'DELETE FROM reading_positions'],
    ['app', 'UPDATE entered_grades SET value = 100'],
    ['app', 'UPDATE question_versions SET text = text'],
    ['app', "INSERT INTO backup_notes VALUES ('database', 1, now())"],
    ['app', 'DELETE FROM _prisma_migrations'],
    ['backup', "INSERT INTO site_state VALUES ('secret_check', 'x', now())"],
    ['backup', 'UPDATE site_state SET value = value'],
    ['backup', "UPDATE users SET role = 'ADMIN'"],
    ['backup', 'DELETE FROM sessions'],
    ['backup', USER],
    ['backup', 'DELETE FROM backup_notes'],
    ['backup', 'CREATE TABLE own (id int)'],
    ['backup', 'CREATE TEMPORARY TABLE own (id int)'],
  ])('the %s: %s', async (role, sql) => {
    await expect(execute(cluster.url(role, DATABASE), sql)).rejects.toThrow(DENIED)
  })

  it('the owner of the tables: no account is deleted, also one without any history', async () => {
    const owner = cluster.url('owner', DATABASE)
    const count = async () => (await withClient(owner, (client) => client.user.count()))
    const before = await count()
    expect(before).toBeGreaterThan(0)
    await expect(execute(owner, 'DELETE FROM users')).rejects.toThrow('History cannot be deleted or rewritten: DELETE on users')
    await expect(execute(owner, 'TRUNCATE users CASCADE')).rejects.toThrow('History cannot be deleted or rewritten: TRUNCATE on users')
    expect(await count()).toBe(before)
  })

  it('the app gives itself a right: PostgreSQL only warns, but nothing changes', async () => {
    await execute(cluster.url('app', DATABASE), `GRANT DELETE ON users TO ${ROLES.app}`)
    expect(await readRights('app')).toEqual(APP_RIGHTS)
  })

  it('and the history is still complete', async () => {
    const [{ entries }] = await withClient(cluster.url('boss', DATABASE), (boss) =>
      boss.$queryRaw<{ entries: number }[]>`SELECT count(*)::int AS entries FROM audit_logs WHERE action = 'test'`)
    expect(entries).toBe(1)
  })
})

describe('what the roles need works', () => {
  it('the app writes a name, and PostgreSQL fills its search with fold_text()', async () => {
    const app = cluster.url('app', DATABASE)
    await withClient(app, async (client) => {
      const user = await client.user.create({
        data: { fullName: 'أُسامة', phoneNumber: '0590000001', idNumberHmac: 'search', idNumberLast4: '0000', role: 'ADMIN' },
      })
      expect(user.searchName).toBe('اسامه')
      expect((await client.user.update({ where: { id: user.id }, data: { fullName: 'هدى' } })).searchName).toBe('هدي')
    })
    await expect(execute(app, "UPDATE users SET search_name = 'x'")).rejects.toThrow(/can only be updated to DEFAULT/)
  })

  it('the app removes an upload, and its parts go with it', async () => {
    const app = cluster.url('app', DATABASE)
    await withClient(app, async (client) => {
      const id = '00000000-0000-4000-8000-000000000001'
      await client.subject.create({ data: { id, name: 'كتاب' } })
      const { id: uploadedById } = await client.user.findFirstOrThrow()
      await client.bookUpload.create({
        data: {
          id, subjectId: id, uploadedById, originalName: 'x.pdf', sizeBytes: 1, lastActivityAt: new Date(),
          parts: { create: { part: 1, etag: 'x', sha256: 'x' } },
        },
      })
      expect(await client.bookUploadPart.count()).toBe(1)
      await client.bookUpload.delete({ where: { id } })
      expect(await client.bookUploadPart.count()).toBe(0)
    })
  })

  it('the app deletes a year, class and subject that nothing belongs to, and no other one', async () => {
    const app = cluster.url('app', DATABASE)
    await withClient(app, async (client) => {
      const day = (text: string) => new Date(`${text}T00:00:00Z`)
      const newYear = (start: number) => client.academicYear.create({
        data: {
          startDate: day(`${start}-09-01`), endDate: day(`${start + 1}-06-30`), semester1Start: day(`${start}-09-01`),
          semester1End: day(`${start + 1}-01-15`), semester2Start: day(`${start + 1}-02-01`), semester2End: day(`${start + 1}-06-30`),
        },
      })
      const year = await newYear(2030)
      const group = await client.class.create({ data: { name: 'صف', academicYearId: year.id, studyYear: 1 } })
      const subject = await client.subject.create({ data: { name: 'مادة' } })
      const offering = { subjectId: subject.id, academicYearId: year.id, semester: 'FIRST' } as const
      const { id: offeringId } = await client.offering.create({ data: offering })
      const inClass = { classId: group.id, offeringId, subjectId: subject.id, semester: 'FIRST' } as const
      await client.classSubject.create({ data: inClass })
      const REFUSED = 'History cannot be deleted or rewritten: DELETE on'
      await expect(client.class.delete({ where: { id: group.id } })).rejects.toThrow(REFUSED)
      await expect(client.subject.delete({ where: { id: subject.id } })).rejects.toThrow(REFUSED)
      await expect(client.academicYear.delete({ where: { id: year.id } })).rejects.toThrow(REFUSED)

      const empty = await newYear(2040)
      const other = await client.class.create({ data: { name: 'خطأ', academicYearId: empty.id, studyYear: 1 } })
      await client.class.delete({ where: { id: other.id } })
      await client.academicYear.delete({ where: { id: empty.id } })
      await client.subject.delete({ where: { id: (await client.subject.create({ data: { name: 'خطأ' } })).id } })
    })
  })

  it('the backup reads everything in one dump, and writes its notes', async () => {
    const url = new URL(cluster.url('backup', DATABASE))
    const { stdout } = await promisify(execFile)('pg_dump', ['--data-only', '-t', 'audit_logs', '-t', 'users', '-t', 'answer_keys'], {
      env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port, PGUSER: url.username, PGPASSWORD: url.password, PGDATABASE: DATABASE },
    })
    expect(stdout).toContain('0590000000')
    for (const bytes of [1, 2]) {
      await execute(cluster.url('backup', DATABASE), `
        INSERT INTO backup_notes VALUES ('database', ${bytes}, now()) ON CONFLICT (name) DO UPDATE SET bytes = EXCLUDED.bytes`)
    }
  })
})

it('works when the owner of the tables does not own the database, as on some hosts', async () => {
  const database = 'hosted'
  await execute(cluster.url('boss', 'postgres'), `CREATE DATABASE ${database}`)
  await execute(cluster.url('boss', database), `GRANT USAGE, CREATE ON SCHEMA public TO ${ROLES.owner}`)
  migrate(cluster.url('owner', database))
  await setRights(database)
  expect(await readRights('app', database)).toEqual(APP_RIGHTS)
  expect(await readRights('backup', database)).toEqual(BACKUP_RIGHTS)
  await expect(execute(cluster.url('app', database), 'CREATE TABLE own (id int)')).rejects.toThrow(DENIED)
})
