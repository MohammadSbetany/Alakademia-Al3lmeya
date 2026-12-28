import type { Prisma, Role } from '@/generated/prisma/client'
import { SESSION_SETTINGS, type SessionSetting } from '../session-settings'

type Tx = Prisma.TransactionClient

// The queries of the operation of the site: its roles and settings, and the cleanup

// ---- The deployment of the database ----

export type Connection = { role: string; database: string }

/** Who is connected to what. `database` is different for two databases with the same name on two servers */
export async function readConnection(tx: Tx): Promise<Connection> {
  const [row] = await tx.$queryRaw<Connection[]>`
    SELECT current_user::text AS role,
      concat_ws(' ', oid, datname, extract(epoch FROM pg_postmaster_start_time())) AS database
    FROM pg_database WHERE datname = current_database()`
  return row
}

export async function roleExists(tx: Tx, role: string): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM pg_roles WHERE rolname = ${role}`
  return rows.length === 1
}

/** The names of the migrations that are completely applied. None when the database is empty */
export async function readMigrations(tx: Tx): Promise<string[]> {
  const [{ exists }] = await tx.$queryRaw<{ exists: boolean }[]>`SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS exists`
  if (!exists) return []
  const rows = await tx.$queryRaw<{ name: string }[]>`
    SELECT migration_name AS name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`
  return rows.map(({ name }) => name)
}

/** All rights of the two roles, in one transaction. Only the owner of the tables can call it */
export async function setSiteRights(tx: Tx, app: string, backup: string): Promise<void> {
  await tx.$queryRaw`SELECT set_site_rights(${app}, ${backup})::text`
}

/** Saves the settings of a connection at the role that is connected. Every role may do this only for itself */
export async function saveSessionSettings(tx: Tx): Promise<void> {
  for (const [name, value] of Object.entries(SESSION_SETTINGS)) {
    await tx.$queryRaw`SELECT set_config(${name}, ${value}, true)`
  }
  await tx.$executeRaw`ALTER ROLE CURRENT_USER SET TimeZone FROM CURRENT`
  await tx.$executeRaw`ALTER ROLE CURRENT_USER SET lock_timeout FROM CURRENT`
  await tx.$executeRaw`ALTER ROLE CURRENT_USER SET idle_in_transaction_session_timeout FROM CURRENT`
  await tx.$executeRaw`ALTER ROLE CURRENT_USER SET statement_timeout FROM CURRENT`
  await tx.$executeRaw`ALTER ROLE CURRENT_USER SET jit FROM CURRENT`
}

/** What a new connection of this role gets, also when this connection is an older one of a pooler */
export async function readSavedSettings(tx: Tx): Promise<Partial<Record<SessionSetting, string>>> {
  const rows = await tx.$queryRaw<{ name: SessionSetting; value: string }[]>`
    SELECT DISTINCT ON (name) split_part(setting, '=', 1) AS name, substr(setting, strpos(setting, '=') + 1) AS value
    FROM pg_db_role_setting, unnest(setconfig) AS setting
    WHERE setrole = current_user::regrole
      AND setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
      AND split_part(setting, '=', 1) = ANY (${Object.keys(SESSION_SETTINGS)}::text[])
    ORDER BY name, setdatabase DESC -- One for this database wins over one for all`
  return Object.fromEntries(rows.map(({ name, value }) => [name, value]))
}

export type RolePower = {
  /** Or something that leads to it: making roles, copying the whole server, or its files and programs */
  isSuperuser: boolean
  /** It owns the database, its schema, or a table or function in it, or belongs to a role that does. Each one is enough to drop the audit log */
  ownsTables: boolean
  changesAuditLog: boolean
  /** Only the backup role must not */
  addsRows: boolean
}

/** What this role could do, whatever set_site_rights() gave it. For the role of the connection and for another one */
export async function readRolePower(tx: Tx, role: string): Promise<RolePower> {
  const [row] = await tx.$queryRaw<RolePower[]>`
    SELECT
      (SELECT rolsuper OR rolcreaterole OR rolreplication FROM pg_roles WHERE rolname = r.name) OR EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname IN ('pg_execute_server_program', 'pg_read_server_files', 'pg_write_server_files') AND pg_has_role(r.name, oid, 'MEMBER')
      ) AS "isSuperuser",
      EXISTS (
        SELECT 1 FROM (
          SELECT datdba AS owner FROM pg_database WHERE datname = current_database()
          UNION SELECT nspowner FROM pg_namespace WHERE nspname = 'public'
          UNION SELECT relowner FROM pg_class WHERE relnamespace = 'public'::regnamespace
          UNION SELECT proowner FROM pg_proc WHERE pronamespace = 'public'::regnamespace
        ) owners WHERE pg_has_role(r.name, owner, 'MEMBER')
      ) AS "ownsTables",
      has_table_privilege(r.name, 'public.audit_logs', 'UPDATE, DELETE, TRUNCATE')
        OR has_any_column_privilege(r.name, 'public.audit_logs', 'UPDATE') AS "changesAuditLog",
      has_table_privilege(r.name, 'public.audit_logs', 'INSERT') AS "addsRows"
    FROM (SELECT ${role}::name AS name) r`
  return row
}

export type DatabaseState = Record<SessionSetting, string> & Omit<RolePower, 'addsRows'>

/** What this connection could do and which settings it has. For the checks of start-checks.ts */
export async function readDatabaseState(tx: Tx): Promise<DatabaseState> {
  const [{ role, ...settings }] = await tx.$queryRaw<(Record<SessionSetting, string> & { role: string })[]>`
    SELECT current_user::text AS role, current_setting('TimeZone') AS "TimeZone", current_setting('lock_timeout') AS lock_timeout,
      current_setting('idle_in_transaction_session_timeout') AS idle_in_transaction_session_timeout,
      current_setting('statement_timeout') AS statement_timeout, current_setting('jit') AS jit`
  return { ...settings, ...(await readRolePower(tx, role)) }
}

/**
 * Saves the check value of the secret when the database has none, or compares it. The comparison is in the database.
 * Two servers that start at once: the first one saves, and the second one waits for it and compares
 */
export async function saveOrCompareSecret(tx: Tx, value: string, now: Date): Promise<'saved' | 'same' | 'other'> {
  const added = await tx.$executeRaw`
    INSERT INTO site_state (name, value, updated_at) VALUES ('secret_check', ${value}, ${now}::timestamptz)
    ON CONFLICT (name) DO NOTHING`
  if (added === 1) return 'saved'
  const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM site_state WHERE name = 'secret_check' AND value = ${value}`
  return rows.length === 1 ? 'same' : 'other'
}

/** Since when each reason of an alarm is there, or null. The backup and the cleanup: the last good one */
export type AlarmFacts = Record<'failuresSince' | 'addressLockSince' | 'adminLockSince' | 'backupAt' | 'cleanupAt', Date | null>

/**
 * What the alarms need from the database, in one query (design §6.2). Only times leave the database, never a number or an address.
 * A lock lasts 15 minutes (rate-limit.ts), so one that ended less than 45 minutes ago was made in the last hour.
 * The lock of a phone number and an ID number together does not count: an admin who mistypes makes one too
 */
export async function readAlarmFacts(tx: Tx, now: Date): Promise<AlarmFacts> {
  const [row] = await tx.$queryRaw<AlarmFacts[]>`
    WITH new_locks AS (
      SELECT identifier, locked_until - interval '15 minutes' AS locked_at FROM rate_limit_locks
      WHERE locked_until > ${now}::timestamptz - interval '45 minutes'
    )
    SELECT
      ( -- The 300th failure of the last hour
        SELECT attempted_at FROM login_attempts
        WHERE attempted_at > ${now}::timestamptz - interval '1 hour' AND successful = false
        ORDER BY attempted_at OFFSET 299 LIMIT 1
      ) AS "failuresSince",
      (SELECT min(locked_at) FROM new_locks WHERE identifier LIKE 'ip:%') AS "addressLockSince",
      (
        SELECT min(locked_at) FROM new_locks
        JOIN users ON identifier IN ('phone:' || phone_number, 'id:' || id_number_hmac)
        WHERE role = 'ADMIN' AND deactivated_at IS NULL
      ) AS "adminLockSince",
      (SELECT saved_at FROM backup_notes WHERE name = 'database') AS "backupAt",
      (SELECT updated_at FROM site_state WHERE name = 'cleanup') AS "cleanupAt"`
  return row
}

// ---- The cleanup of the login records ----

/** At most this many rows in one transaction, so that a login never waits long */
export const CLEANUP_ROWS = 5_000

// Each one deletes one part, and returns how many rows it found. SKIP LOCKED: two servers take different rows, and
// a row that a login is changing at this moment stays for the next run

/** Attempts that failed or never got a result, 30 days after the attempt (2.1) */
export const deleteOldFailures = (tx: Tx, now: Date): Promise<number> => tx.$executeRaw`
  WITH old AS (
    SELECT id FROM login_attempts
    WHERE attempted_at < ${now}::timestamptz - interval '30 days' AND successful IS DISTINCT FROM true
    ORDER BY attempted_at LIMIT ${CLEANUP_ROWS} FOR UPDATE SKIP LOCKED
  )
  DELETE FROM login_attempts a USING old WHERE a.id = old.id`

/** Successful attempts after 12 months (2.2) */
export const deleteOldSuccesses = (tx: Tx, now: Date): Promise<number> => tx.$executeRaw`
  WITH old AS (
    SELECT id FROM login_attempts
    WHERE attempted_at < ${now}::timestamptz - interval '12 months' AND successful
    ORDER BY attempted_at LIMIT ${CLEANUP_ROWS} FOR UPDATE SKIP LOCKED
  )
  DELETE FROM login_attempts a USING old WHERE a.id = old.id`

/** Locks one day after their end (2.3) */
export const deleteOldLocks = (tx: Tx, now: Date): Promise<number> => tx.$executeRaw`
  WITH old AS (
    SELECT id FROM rate_limit_locks WHERE locked_until < ${now}::timestamptz - interval '1 day'
    LIMIT ${CLEANUP_ROWS} FOR UPDATE SKIP LOCKED
  )
  DELETE FROM rate_limit_locks l USING old WHERE l.id = old.id`

/** Sessions that have ended. Like findSessionUser(), a session is not valid any more at the moment of its end */
export const deleteEndedSessions = (tx: Tx, now: Date): Promise<number> => tx.$executeRaw`
  WITH old AS (
    SELECT id FROM sessions WHERE expires_at <= ${now}::timestamptz
    LIMIT ${CLEANUP_ROWS} FOR UPDATE SKIP LOCKED
  )
  DELETE FROM sessions s USING old WHERE s.id = old.id`

/** Remembers a moment under this name. When two servers save at once, the later moment stays. One that is far later came from a wrong clock */
export async function saveSiteTime(tx: Tx, name: 'cleanup', now: Date): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO site_state (name, value, updated_at) VALUES (${name}, ${now.toISOString()}, ${now}::timestamptz)
    ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
    WHERE site_state.updated_at < EXCLUDED.updated_at OR site_state.updated_at > EXCLUDED.updated_at + interval '1 hour'`
}

// ---- The keys and the sessions (add-secret and end-sessions) ----

export async function readDatabaseName(tx: Tx): Promise<string> {
  const [{ name }] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`
  return name
}

/** Everything that login reads or writes, and the check value: a site that starts now waits, and then finds the new one */
export async function lockLoginTables(tx: Tx): Promise<void> {
  await tx.$executeRaw`LOCK TABLE users, login_attempts, rate_limit_locks, sessions, site_state IN ACCESS EXCLUSIVE MODE`
}

/** Other connections of this role to this database, for example of the running site */
export async function countOtherConnections(tx: Tx): Promise<number> {
  // In one transaction PostgreSQL gives the first answer again and again, without this
  await tx.$queryRaw`SELECT pg_stat_clear_snapshot()::text`
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_stat_activity
    WHERE usename = current_user AND datname = current_database() AND pid <> pg_backend_pid()`
  return count
}

export async function readSecretCheck(tx: Tx): Promise<string | null> {
  const row = await tx.siteState.findUnique({ where: { name: 'secret_check' }, select: { value: true } })
  return row?.value ?? null
}

export async function replaceSecretCheck(tx: Tx, value: string, now: Date): Promise<void> {
  await tx.siteState.update({ where: { name: 'secret_check' }, data: { value, updatedAt: now } })
}

const HMAC_ROWS = 5_000
type HmacRow = { id: string; hmac: string }

/** Changes the value of the ID number of every account and login attempt, in parts. Returns the number of accounts */
export async function changeIdNumberHmacs(tx: Tx, change: (hmac: string) => string): Promise<number> {
  const all = async (read: (after: string | null) => Promise<HmacRow[]>, save: (ids: string[], hmacs: string[]) => Promise<number>) => {
    let total = 0
    for (let after: string | null = null; ; ) {
      const rows = await read(after)
      if (rows.length === 0) return total
      total += await save(rows.map(({ id }) => id), rows.map(({ hmac }) => change(hmac)))
      after = rows.at(-1)!.id
    }
  }
  const accounts = await all(
    (after) => tx.$queryRaw`
      SELECT id, id_number_hmac AS hmac FROM users WHERE ${after}::uuid IS NULL OR id > ${after}::uuid ORDER BY id LIMIT ${HMAC_ROWS}`,
    (ids, hmacs) => tx.$executeRaw`
      UPDATE users SET id_number_hmac = new.hmac FROM unnest(${ids}::uuid[], ${hmacs}::text[]) AS new (id, hmac) WHERE users.id = new.id`
  )
  await all(
    (after) => tx.$queryRaw`
      SELECT id, id_number_hmac AS hmac FROM login_attempts
      WHERE ${after}::uuid IS NULL OR id > ${after}::uuid ORDER BY id LIMIT ${HMAC_ROWS}`,
    (ids, hmacs) => tx.$executeRaw`
      UPDATE login_attempts a SET id_number_hmac = new.hmac FROM unnest(${ids}::uuid[], ${hmacs}::text[]) AS new (id, hmac) WHERE a.id = new.id`
  )
  return accounts
}

/** The names of the locks have the values of ID numbers */
export async function deleteAllLocks(tx: Tx): Promise<void> {
  await tx.rateLimitLock.deleteMany()
}

/** Waits for every login that is not saved yet, so its session is seen too. Pages go on reading sessions */
export async function stopNewSessions(tx: Tx): Promise<void> {
  await tx.$executeRaw`LOCK TABLE sessions IN SHARE ROW EXCLUSIVE MODE`
}

/** Without a role: all sessions. Returns how many */
export async function deleteSessionsOfRole(tx: Tx, role?: Role): Promise<number> {
  return (await tx.session.deleteMany({ where: role && { user: { role } } })).count
}

// ---- The checks before and after a deployment ----

export type ServerState = {
  /** The way to PostgreSQL, or only from a connection pooler to it */
  encrypted: boolean
  verbosity: string
  /** Of auto_explain. Null: not loaded and not set. '-1': it logs nothing */
  explainFrom: string | null
}

export async function readServerState(tx: Tx): Promise<ServerState> {
  const [row] = await tx.$queryRaw<ServerState[]>`
    SELECT coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS encrypted,
      current_setting('log_error_verbosity') AS verbosity,
      current_setting('auto_explain.log_min_duration', true) AS "explainFrom"`
  return row
}

/** The moments at which these days start in Hebron, by the time zone data of PostgreSQL. The last one is after `days` days */
export async function readDayStarts(tx: Tx, from: string, days: number): Promise<{ day: string; start: Date }[]> {
  return tx.$queryRaw<{ day: string; start: Date }[]>`
    SELECT d.day::text AS day, d.day::timestamp AT TIME ZONE 'Asia/Hebron' AS start
    FROM (SELECT ${from}::date + n AS day FROM generate_series(0, ${days}::int) n) d ORDER BY d.day`
}

export async function findLastBackup(tx: Tx): Promise<Date | null> {
  const note = await tx.backupNote.findUnique({ where: { name: 'database' }, select: { savedAt: true } })
  return note?.savedAt ?? null
}

export function countUsersByHmac(tx: Tx, idNumberHmacs: string[]): Promise<number> {
  return tx.user.count({ where: { idNumberHmac: { in: idNumberHmacs } } })
}

/** The address of the last login attempt with this phone number. Undefined: there is none */
export async function findAttemptAddress(tx: Tx, phoneNumber: string): Promise<string | null | undefined> {
  const attempt = await tx.loginAttempt.findFirst({ where: { phoneNumber }, orderBy: { attemptedAt: 'desc' }, select: { ipAddress: true } })
  return attempt?.ipAddress
}

export type ExamsNow = {
  /** Students who are answering at this moment, and when the last one must be finished */
  running: number
  runningUntil: Date | null
  /** Midterm, final and additional exams, and their makeup exams, that start until `soon` */
  starting: number
  firstStart: Date | null
  /** Exams and makeup exams of every type that a student could start now */
  open: number
  openUntil: Date | null
}

/** What a new version would disturb (security-operations 8.3). A cancelled exam and a withdrawn makeup exam do not count */
export async function readExamsNow(tx: Tx, now: Date, soon: Date): Promise<ExamsNow> {
  const [row] = await tx.$queryRaw<ExamsNow[]>`
    WITH valid AS (SELECT id, type, starts_at, ends_at FROM exams WHERE published_at IS NOT NULL AND cancelled_at IS NULL),
    periods AS (
      SELECT type, starts_at, ends_at FROM valid
      UNION ALL
      SELECT v.type, m.starts_at, m.ends_at FROM exam_makeups m JOIN valid v ON v.id = m.exam_id WHERE m.withdrawn_at IS NULL
    ),
    attempts AS (
      SELECT count(*)::int AS running, max(a.ends_at) AS until FROM exam_attempts a JOIN valid v ON v.id = a.exam_id
      WHERE a.end_kind IS NULL AND a.ends_at > ${now}::timestamptz
    )
    SELECT a.running, a.until AS "runningUntil",
      count(*) FILTER (WHERE p.starts)::int AS starting, min(p.starts_at) FILTER (WHERE p.starts) AS "firstStart",
      count(*) FILTER (WHERE p.is_open)::int AS open, max(p.ends_at) FILTER (WHERE p.is_open) AS "openUntil"
    FROM attempts a LEFT JOIN (
      SELECT starts_at, ends_at, type <> 'DEMO' AND starts_at > ${now}::timestamptz AND starts_at <= ${soon}::timestamptz AS starts,
        starts_at <= ${now}::timestamptz AND ends_at > ${now}::timestamptz AS is_open
      FROM periods
    ) p ON true
    GROUP BY a.running, a.until`
  return row
}
