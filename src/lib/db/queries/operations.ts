import type { Prisma } from '@/generated/prisma/client'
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

export type DatabaseState = Record<SessionSetting, string> & {
  isSuperuser: boolean
  /** It owns a table of the site, or belongs to the role that does */
  ownsTables: boolean
  changesAuditLog: boolean
}

/** What this connection could do and which settings it has. For the checks of start-checks.ts */
export async function readDatabaseState(tx: Tx): Promise<DatabaseState> {
  const [row] = await tx.$queryRaw<DatabaseState[]>`
    SELECT current_setting('TimeZone') AS "TimeZone", current_setting('lock_timeout') AS lock_timeout,
      current_setting('idle_in_transaction_session_timeout') AS idle_in_transaction_session_timeout,
      (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS "isSuperuser",
      EXISTS (
        SELECT 1 FROM pg_class
        WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND pg_has_role(relowner, 'MEMBER')
      ) AS "ownsTables",
      has_table_privilege('public.audit_logs', 'UPDATE, DELETE, TRUNCATE')
        OR has_any_column_privilege('public.audit_logs', 'UPDATE') AS "changesAuditLog"`
  return row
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

/** Remembers a moment under this name. When two servers save at once, the later moment stays */
export async function saveSiteTime(tx: Tx, name: 'cleanup', now: Date): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO site_state (name, value, updated_at) VALUES (${name}, ${now.toISOString()}, ${now}::timestamptz)
    ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
    WHERE site_state.updated_at < EXCLUDED.updated_at`
}
