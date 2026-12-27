import type { DatabaseState } from '@/lib/db/queries/operations'

/** What can be wrong with the connection of the site. The first one makes the site save wrong times */
export type DatabaseProblem = 'timeZone' | 'superuser' | 'ownsTables' | 'auditLog' | 'timeLimits'

/** For the log of the site and the output of `npm run db:deploy`. No role, address or name */
export const PROBLEMS: Record<DatabaseProblem, string> = {
  timeZone: 'another time zone than UTC is saved for the app role in this database',
  superuser: 'the app role is a superuser',
  ownsTables: 'the app role owns tables, or belongs to the role that owns them',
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
    ['timeLimits', state.lock_timeout === '0' || state.idle_in_transaction_session_timeout === '0'],
  ]
  return checks.filter(([, isWrong]) => isWrong).map(([problem]) => problem)
}
