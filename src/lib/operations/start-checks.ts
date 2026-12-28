import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { db } from '@/lib/db'
import { readDatabaseState, readMigrations, saveOrCompareSecret, type DatabaseState } from '@/lib/db/queries/operations'
import { secretCheckValue } from './secret-check'

/** What can be wrong with the connection of the site. The first one makes the site save wrong times */
export type DatabaseProblem = 'timeZone' | 'superuser' | 'ownsTables' | 'auditLog' | 'timeLimits'

/**
 * Compares the database with the migrations beside the code. An older database misses columns or protections. A newer one is the
 * work of a newer version, so somebody started an old copy of the site. Null: they fit, or the folder is not there
 */
export async function findMigrationProblem(): Promise<'missing' | 'unknown' | null> {
  const names = await readdir(join(/*turbopackIgnore: true*/ process.cwd(), 'prisma/migrations')).catch(() => [])
  const own = names.filter((name) => /^\d{14}_/.test(name))
  if (own.length === 0) return null
  const applied = await readMigrations(db)
  if (own.some((name) => !applied.includes(name))) return 'missing'
  return applied.some((name) => !own.includes(name)) ? 'unknown' : null
}
/** For the log of the site and the output of `npm run check:deployment` */
export const MIGRATION_PROBLEMS = {
  missing: 'the database does not have all migrations of this version. Run npm run db:deploy',
  unknown: 'the database has a migration that this version of the site does not know. Start the newest version',
}

/** For the log of the site and the output of `npm run db:deploy`. No role, address or name */
export const PROBLEMS: Record<DatabaseProblem, string> = {
  timeZone: 'another time zone than UTC is saved for the app role in this database',
  superuser: 'the app role is a superuser, or can make roles or use the files and programs of the database server',
  ownsTables: 'the app role owns the database or something in it, or belongs to the role that does',
  auditLog: 'the app role can change the audit log',
  timeLimits: 'a time limit of the app role is 0 in this database',
}

/** Which rules a connection of the site breaks (design §4.4) */
export function findDatabaseProblems(state: DatabaseState): DatabaseProblem[] {
  const checks: [DatabaseProblem, boolean][] = [
    ['timeZone', state.TimeZone !== 'UTC'],
    ['superuser', state.isSuperuser],
    ['ownsTables', state.ownsTables],
    ['auditLog', state.changesAuditLog],
    ['timeLimits', [state.lock_timeout, state.idle_in_transaction_session_timeout, state.statement_timeout].includes('0')],
  ]
  return checks.filter(([, isWrong]) => isWrong).map(([problem]) => problem)
}

/** The site has the address of the role that owns the tables, so a thief of the site has it too (3.7) */
export const knowsOwnerAddress = (): boolean => Boolean(process.env.OWNER_DATABASE_URL)

/**
 * The checks of the database when the site starts. Returns why the site must stop, or null.
 * Only what would save wrong data stops it. The rest goes into the log, and is an alarm.
 * Throws when the database does not answer.
 */
export async function checkDatabase(): Promise<string | null> {
  const problems = findDatabaseProblems(await readDatabaseState(db))
  if (problems.includes('timeZone')) {
    return `The site stops, because it would save wrong times: ${PROBLEMS.timeZone}. Run npm run db:deploy`
  }
  const secret = await saveOrCompareSecret(db, secretCheckValue(), new Date())
  if (secret === 'other') {
    return 'The site stops, because no login would work: HMAC_SECRET is not the one that this database was used with'
  }
  if (secret === 'saved') console.log('The check value of HMAC_SECRET is saved now. From now on the site starts only with this secret')
  for (const problem of problems) console.error(`Configuration error: ${PROBLEMS[problem]}`)
  const migration = await findMigrationProblem()
  if (migration) console.error(`Configuration error: ${MIGRATION_PROBLEMS[migration]}`)
  if (knowsOwnerAddress()) console.error('Configuration error: the site has OWNER_DATABASE_URL. Set it only for npm run db:deploy')
  return null
}
