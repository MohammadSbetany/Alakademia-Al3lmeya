import type { DatabaseState } from '@/lib/db/queries/operations'

/** What can be wrong with the connection of the site. The first one makes the site save wrong times */
export type DatabaseProblem = 'timeZone' | 'superuser' | 'ownsTables' | 'auditLog' | 'timeLimits'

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
