import { Prisma, type Role } from '@/generated/prisma/client'
import { recordAuditLogs, type AuditAction } from '@/lib/audit'
import { db } from '@/lib/db'
import { runAfterCommit, type AfterCommit } from '@/lib/db/after-commit'
import { lockActor } from '@/lib/db/queries/academic-changes'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { hasSession } from '@/lib/db/queries/sessions'
import type { MessageKey } from '@/lib/i18n'
import { hebronDay, type Day } from './calendar'
import { unconfirmed, type WarningGroup } from './warnings'

/** What stopped an action for some of its records, for example lectures (spec 5) */
export type RefusedRecord = { id: string; error: MessageKey }

export type Outcome<T> =
  | { success: true; data: T }
  | {
      success: false
      error: MessageKey
      field?: string
      params?: Record<string, string>
      refused?: RefusedRecord[]
    }
  /** `adminOnly`: a teacher sees the warnings, but only admin can go on (spec 6, 1.3) */
  | { success: false; warnings: WarningGroup[]; adminOnly?: true }

/** `fromSession`: the change comes from a request, so this user must still have a session when it is saved */
export type Actor = { id: string; role: Role; fromSession?: true } | 'automatic'
export type ChangeContext = { actor: Actor; ipAddress: string | null; clock: () => Date }
/** From authorizeChange(): always a user, never an automatic change */
export type UserContext = ChangeContext & { actor: { id: string; role: Role; fromSession: true } }

export type Change = {
  tx: Prisma.TransactionClient
  /** The moment after the wait for the locks of runChange(). readClock() moves it after a later lock */
  now: Date
  today: Day
  clock: () => Date
  /** What the change decided is wrong from this moment on, so it must be saved before. commitBefore() sets it */
  validUntil: Date | null
  /** Null for an automatic change, as the role */
  actorId: string | null
  role: Role | null
  automatic: boolean
  ipAddress: string | null
  /** Runs after the commit, before the answer. An error in here changes neither the answer nor what was saved */
  afterCommit: AfterCommit
}

/** An operation: it runs in runChange(), and is what a Server Action calls */
export type Op<I, T = null> = (ctx: ChangeContext, input: I) => Promise<Outcome<T>>
/** The fingerprints of the warnings that admin saw. Empty on the first try */
export type Confirmed = { confirmed: string[] }
/** A student whom the action leaves out, while it is saved for the others (7.12) */
export type RefusedStudent = { studentId: string; name: string; error: MessageKey }

export const DONE = { success: true as const, data: null }

export const fail = (error: MessageKey, field?: string) => ({ success: false as const, error, field })

/** Undoes the transaction, and carries the answer out of it */
class Rollback extends Error {
  // Not `constructor(readonly outcome)`: Node.js runs the scripts, such as the seed, without that syntax
  readonly outcome: Outcome<never>
  constructor(outcome: Outcome<never>) {
    super('rollback')
    this.outcome = outcome
  }
}

/** The work took too long: from this moment on, the same change has another answer */
class TooLate extends Error {}

type AdapterCause = { kind?: string; originalCode?: string }

/** A raw query, such as the lock itself, gives P2010 with the cause inside. Other queries give P2034 */
function findCause(error: unknown): 'deadlock' | 'late' | 'busy' | 'duplicate' | null {
  if (error instanceof TooLate) return 'late'
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null
  const { cause } = (error.meta?.driverAdapterError ?? {}) as { cause?: AdapterCause }
  if (error.code === 'P2034' || cause?.kind === 'TransactionWriteConflict') return 'deadlock'
  if (cause?.originalCode === '55P03') return 'busy' // Waited longer than lock_timeout
  // Other changes that wait used up all connections. Or several waits together passed the limit of a transaction, which Prisma
  // has then rolled back: a commit that was sent never gives this error
  if (error.code === 'P2028' && /Unable to start a transaction|expired transaction/.test(error.message)) return 'busy'
  return error.code === 'P2002' ? 'duplicate' : null
}

const TRIES = 3

/**
 * Every change of the academic structure runs in here, one at a time. Lock order: the advisory lock,
 * the queue and the row of the acting user, everything else (all locks: §6.1 of the design). Never call it while holding a user row or a login lock.
 * `work` can run again after a deadlock, after commitBefore() or when a unique index refused it, so it changes nothing outside its
 * transaction.
 * `lock` is only for later specs that do not change this structure: another advisory lock, or null for none.
 */
export async function runChange<T>(
  ctx: ChangeContext,
  work: (change: Change) => Promise<Outcome<T>>,
  lock: string | null = 'academic-structure'
): Promise<Outcome<T>> {
  for (let attempt = 1; ; attempt++) {
    const afterCommit: AfterCommit = [] // New for every try, because a lost one saved nothing
    let saved: Outcome<T>
    try {
      // READ COMMITTED: a transaction that waited must see what the one before it saved
      saved = await db.$transaction((tx) => runOnce(tx, ctx, work, lock, afterCommit), {
        isolationLevel: 'ReadCommitted',
      })
    } catch (error) {
      if (error instanceof Rollback) return error.outcome
      const cause = findCause(error)
      // Everything was rolled back. After a duplicate, `work` now sees the row that another change saved first, and answers
      // as if it came later: the same request sent twice at the same moment is saved, not refused
      if ((cause === 'deadlock' || cause === 'late' || cause === 'duplicate') && attempt < TRIES) continue
      if (cause === 'duplicate') return fail('academics.staleData') // A unique index caught it
      if (cause === 'busy' || cause === 'late') return fail('auth.busy')
      throw error
    }
    await runAfterCommit(afterCommit) // Outside the try, so a deadlock in there does not repeat the change
    return saved
  }
}

async function runOnce<T>(
  tx: Prisma.TransactionClient,
  { actor, ipAddress, clock }: ChangeContext,
  work: (change: Change) => Promise<Outcome<T>>,
  lock: string | null,
  afterCommit: AfterCommit
): Promise<Outcome<T>> {
  if (lock !== null) await waitForKeys(tx, [lock])
  const automatic = actor === 'automatic'
  // Before any foreign key locks a user row. Otherwise the deactivation of an account could deadlock with it
  if (!automatic && !(await lockActor(tx, actor))) throw new Rollback(fail('auth.actionForbidden'))
  // Another admin may have ended the sessions during the wait, because someone else uses this login (20.12)
  if (!automatic && actor.fromSession && !(await hasSession(tx, actor.id))) {
    throw new Rollback(fail('auth.sessionExpired'))
  }

  const now = clock() // After the wait, so the order of changes and of times is the same
  const change: Change = {
    tx,
    now,
    today: hebronDay(now),
    clock,
    validUntil: null,
    actorId: automatic ? null : actor.id,
    role: automatic ? null : actor.role,
    automatic,
    ipAddress,
    afterCommit,
  }
  const outcome = await work(change)
  if (!outcome.success) throw new Rollback(outcome)
  if (change.validUntil !== null && clock() >= change.validUntil) throw new TooLate('The change must run again')
  return outcome
}

/** After every other wait for a lock, so the order of changes and of times stays the same */
export function readClock(change: Change): void {
  change.now = change.clock()
  change.today = hebronDay(change.now)
}

/** When this moment comes before the change is saved, everything is undone and the work runs again with the new time */
export function commitBefore(change: Change, moment: Date): void {
  if (change.validUntil === null || moment < change.validUntil) change.validUntil = moment
}

/** Writes the audit entries of a change, in its transaction. Reasons and names are free text, so long numbers are hidden. */
export async function recordChange(
  { tx, actorId, automatic, ipAddress }: Change,
  entries: { action: AuditAction; details: Prisma.InputJsonObject }[]
): Promise<void> {
  await recordAuditLogs(
    tx,
    entries.map(({ action, details }) => ({
      userId: actorId,
      action,
      ipAddress,
      details: { ...withoutLongNumbers(details), ...(automatic && { automatic }) },
    }))
  )
}

/**
 * 7 or more digits can be a phone or ID number, in the digits of any keyboard (21.5). With spaces or dashes
 * between them, it is a phone number if it starts with + or 0 (also \u0660 or \u06F0) and has 9 or more. A date has at most 8.
 * An ID number in groups is hidden too. A number that admin writes in another way, for example in words, stays.
 */
const LONG_NUMBER = /\p{Nd}{7,}|(?:\+[\s-]?\p{Nd}|[0\u0660\u06F0])(?:[\s-]?\p{Nd}){8,}/gu
/** 0599.123.456, 0599/123456 or (0599) 123 456. A date never starts with 05 and a third digit */
const PHONE_NUMBER = /(?<!\p{Nd})[0\u0660\u06F0][5\u0665\u06F5]\p{Nd}(?:[^\p{L}\p{Nd}]{0,3}\p{Nd}){7}/gu
/** An ID number in groups, such as 123 456 789 or 123.456.789: groups of 3 or more digits with 9 or more in all. A date has groups of 2 */
const GROUPED_NUMBER = /(?<!\p{Nd})\p{Nd}{3,}(?:[\s./_\u2010-\u2015-]\p{Nd}{3,})+(?!\p{Nd})/gu
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const hideNumbers = (text: string): string =>
  text
    .replace(LONG_NUMBER, '…')
    .replace(PHONE_NUMBER, '…')
    .replace(GROUPED_NUMBER, (groups) => (groups.replace(/\P{Nd}/gu, '').length >= 9 ? '…' : groups))
/** In every text of the entry, also inside `old`, `new` and the warnings */
const withoutLongNumbers = (details: Prisma.InputJsonObject): Prisma.InputJsonObject =>
  JSON.parse(JSON.stringify(details), (_key, value) => (typeof value === 'string' && !ID.test(value) ? hideNumbers(value) : value))

/** Only the fields that change, for the audit entry. Null: nothing changes, so nothing is saved */
export function changes<T extends object>(before: T, after: T): { old: Partial<T>; new: Partial<T> } | null {
  const fields = (Object.keys(after) as (keyof T)[]).filter((field) => before[field] !== after[field])
  if (fields.length === 0) return null
  const pick = (from: T) => Object.fromEntries(fields.map((field) => [field, from[field]])) as Partial<T>
  return { old: pick(before), new: pick(after) }
}

/**
 * Another admin changed one of these fields since the page was opened, and saving would bring the old value
 * back (20.13). `shown` is what the page showed. The Server Actions always send it.
 */
export const isOldPage = <T extends object>(changed: { old: Partial<T> }, shown: T | undefined): boolean =>
  shown !== undefined && (Object.keys(changed.old) as (keyof T)[]).some((f) => changed.old[f] !== shown[f])

/** Null: go on. Admin confirms the warnings. A teacher never can, whatever the request contains (1.3) */
export function stopFor(c: Change, groups: WarningGroup[], confirmed: string[]): Outcome<never> | null {
  if (c.role !== 'ADMIN') return groups.length > 0 ? { success: false, warnings: groups, adminOnly: true } : null
  const open = unconfirmed(groups, confirmed, false)
  return open && { success: false, warnings: open }
}
