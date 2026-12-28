import { env } from '@/lib/config/env'
import { db } from '@/lib/db'
import { readAlarmFacts, readDatabaseState } from '@/lib/db/queries/operations'
import { lastMissingAddress } from '@/lib/security'
import { describeError } from '@/lib/security/log-error'
import { manyErrorsSince } from './error-count'
import { findDatabaseProblems, findMigrationProblem, knowsOwnerAddress } from './start-checks'

const HOUR_MS = 60 * 60 * 1000
/** A backup and a cleanup run every hour, so three of them are missing */
const MISSING_AFTER_MS = 3 * HOUR_MS
const KEEP_MS = 30_000
const MAX_WAIT_MS = 5_000

/** In the order of the page. The log uses these names too */
export type AlarmName = 'failedLogins' | 'adminAttack' | 'errors' | 'backup' | 'cleanup' | 'configuration'
/** `since` null: not active */
export type Alarm = { name: AlarmName; since: Date | null }

type Memory = {
  since: Partial<Record<AlarmName, Date | null>>
  answer?: { at: number; alarms: Alarm[] | null }
  running?: Promise<Alarm[] | null>
  unreadable?: boolean
}
// One for the start of the server, the pages and the routes, which Next.js builds apart from each other
const shared = globalThis as typeof globalThis & { siteAlarms?: Memory }
const memory: Memory = (shared.siteAlarms ??= { since: {} })

/** The six alarms (5.3). Never a number, address or name: only what is wrong and since when */
async function readAlarms(now: Date): Promise<Alarm[]> {
  const startedAt = new Date(now.getTime() - process.uptime() * 1000)
  const facts = await readAlarmFacts(db, now)
  const since: Record<AlarmName, Date | null> = {
    failedLogins: earliest(facts.failuresSince, facts.addressLockSince),
    adminAttack: facts.adminLockSince,
    errors: manyErrorsSince(now),
    backup: missingBackup(facts.backupAt, startedAt, now),
    cleanup: missingCleanup(facts.cleanupAt, startedAt, now),
    configuration: earliest((await hasWrongSettings()) ? now : null, missingAddressSince(now)),
  }
  return (Object.keys(since) as AlarmName[]).map((name) => ({ name, since: since[name] }))
}

/** Asked each time, so the alarm ends when somebody corrected the role or applied the migrations. A developer owns the tables, so only in production */
async function hasWrongSettings(): Promise<boolean> {
  if (env.NODE_ENV !== 'production') return false
  if (knowsOwnerAddress() || findDatabaseProblems(await readDatabaseState(db)).length > 0) return true
  return (await findMigrationProblem()) !== null
}

/** Saved by a computer with a wrong clock. It says nothing about the last hours, and would hide a missing backup until that day */
export const isInFuture = (time: Date, now: Date): boolean => time.getTime() > now.getTime() + 5 * 60 * 1000

/** Nobody makes a backup on the computer of a developer */
function missingBackup(last: Date | null, startedAt: Date, now: Date): Date | null {
  if (env.NODE_ENV === 'development') return null
  return last ? missingSince(last, now) : startedAt
}

/** A developer starts and stops the site all the time. The last run is then from yesterday, and the next one comes after 5 minutes */
function missingCleanup(last: Date | null, startedAt: Date, now: Date): Date | null {
  if (env.NODE_ENV === 'development') return null
  return missingSince(last ?? startedAt, now)
}

function missingAddressSince(now: Date): Date | null {
  const last = lastMissingAddress()
  return last !== null && last > now.getTime() - HOUR_MS ? new Date(last) : null
}

function earliest(...times: (Date | null)[]): Date | null {
  const known = times.filter((time) => time !== null).map(Number)
  return known.length > 0 ? new Date(Math.min(...known)) : null
}

function missingSince(last: Date, now: Date): Date | null {
  if (isInFuture(last, now)) return now
  const since = new Date(last.getTime() + MISSING_AFTER_MS)
  return since < now ? since : null
}

/** One line for each alarm that starts or ends (5.10). An active alarm keeps the time of its start */
function noteChanges(alarms: Alarm[]): Alarm[] {
  return alarms.map(({ name, since: found }) => {
    const before = memory.since[name] ?? null
    const since = found && earliest(before, found)
    if (since && !before) console.error(`Alarm started: ${name}`)
    if (!since && before) console.log(`Alarm ended: ${name}`)
    memory.since[name] = since
    return { name, since }
  })
}

/** One line when the alarms cannot be read any more, and one when they can */
function noteUnreadable(reason: string | null): void {
  if (reason !== null && !memory.unreadable) console.error(`The alarms cannot be read: ${reason}`)
  if (reason === null && memory.unreadable) console.log('The alarms can be read again')
  memory.unreadable = reason !== null
}

async function ask(): Promise<Alarm[] | null> {
  let alarms: Alarm[] | null = null
  try {
    alarms = noteChanges(await readAlarms(new Date()))
    noteUnreadable(null)
  } catch (error) {
    noteUnreadable(describeError(error))
  }
  memory.answer = { at: Date.now(), alarms }
  return alarms
}

/**
 * All alarms, or null when the database does not give them within 5 seconds. Never throws.
 * The answer is kept for 30 seconds, also a failure, and only one question runs at a time (5.8). `fresh` asks now.
 */
export async function currentAlarms({ fresh = false } = {}): Promise<Alarm[] | null> {
  const { answer } = memory
  // A clock that was set back must not keep an old answer
  if (!fresh && answer && Math.abs(Date.now() - answer.at) < KEEP_MS) return answer.alarms

  memory.running ??= ask().finally(() => { memory.running = undefined })
  let timer: NodeJS.Timeout | undefined
  const tooLate = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      noteUnreadable('no answer within 5 seconds')
      memory.answer = { at: Date.now(), alarms: null }
      resolve(null)
    }, MAX_WAIT_MS)
  })
  try {
    return await Promise.race([memory.running, tooLate])
  } finally {
    clearTimeout(timer)
  }
}
