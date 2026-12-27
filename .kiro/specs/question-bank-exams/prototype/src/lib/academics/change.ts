import { Prisma } from '@/generated/prisma/client'
import type { Role } from '@/generated/prisma/enums'
import { createAuditLog } from '@/lib/db/queries/audit-logs'
import type { AuditAction } from '@/lib/audit'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import type { MessageKey } from '@/lib/i18n'
import { hebronDay, type Day } from './calendar'
import type { WarningGroup } from './warnings'

/** What stopped an action for several records, for example a lecture (spec 5, 4.10) */
export type Refused = { id: string; error: MessageKey }

export type Outcome<T> =
  | { success: true; data: T }
  | { success: false; error: MessageKey; field?: string; params?: Record<string, string>; refused?: Refused[] }
  | { success: false; warnings: WarningGroup[]; /** 1.3 of spec 6: a teacher cannot go on */ adminOnly?: true }

export type Actor = { id: string; role: Role } | 'automatic'
export type ChangeContext = { actor: Actor; ipAddress: string | null; clock: () => Date }

export type Change = {
  tx: Prisma.TransactionClient
  /** After the wait for the locks of runChange(). A later lock reads it again with clock() */
  now: Date
  clock: () => Date
  /** Null for an automatic change */
  role: Role | null
  today: Day
  /** Null for an automatic change */
  actorId: string | null
  automatic: boolean
  ipAddress: string | null
}

export const fail = (error: MessageKey, field?: string) => ({ success: false as const, error, field })

class Rollback extends Error {
  constructor(readonly outcome: Outcome<never>) { super('rollback') }
}

type AdapterCause = { kind?: string; originalCode?: string }

/** A raw query, such as the lock itself, gives P2010 with the cause inside. Other queries give P2034 */
function findCause(error: unknown): 'deadlock' | 'busy' | 'duplicate' | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null
  if (error.code === 'P2028' && error.message.includes('Unable to start a transaction')) return 'busy'
  const { cause } = (error.meta?.driverAdapterError ?? {}) as { cause?: AdapterCause }
  if (error.code === 'P2034' || cause?.kind === 'TransactionWriteConflict') return 'deadlock'
  if (cause?.originalCode === '55P03') return 'busy' // Waited longer than lock_timeout
  return error.code === 'P2002' ? 'duplicate' : null
}

const LOCK = 'academic-structure'
const TRIES = 3

/** Every change of this spec runs in here, one at a time. */
export async function runChange<T>(
  ctx: ChangeContext, work: (change: Change) => Promise<Outcome<T>>, lock: string | null = LOCK
): Promise<Outcome<T>> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        if (lock) await waitForKeys(tx, [lock])
        const { actor } = ctx
        if (actor !== 'automatic') {
          // Also the first row lock, before any foreign key locks a user row
          const rows = await tx.$queryRaw<unknown[]>`
            SELECT 1 FROM users WHERE id = ${actor.id}::uuid AND role = ${actor.role}::"Role"
              AND deactivated_at IS NULL FOR SHARE`
          if (rows.length === 0) throw new Rollback(fail('auth.actionForbidden'))
        }
        const now = ctx.clock() // After the wait, so the order of changes and of times is the same
        const outcome = await work({
          tx, now, clock: ctx.clock, today: hebronDay(now), ipAddress: ctx.ipAddress,
          role: actor === 'automatic' ? null : actor.role,
          actorId: actor === 'automatic' ? null : actor.id, automatic: actor === 'automatic',
        })
        if (!outcome.success) throw new Rollback(outcome)
        return outcome
      }, { isolationLevel: 'ReadCommitted' })
    } catch (error) {
      if (error instanceof Rollback) return error.outcome
      const cause = findCause(error)
      if (cause === 'deadlock' && attempt < TRIES) continue // Everything was rolled back
      if (cause === 'duplicate') return fail('academics.staleData') // A unique index caught it
      if (cause === 'busy') return fail('auth.busy')
      throw error
    }
  }
}

/** Stands for recordChange() on master, which also hides long numbers in reasons */
export async function recordChange(
  { tx, actorId, automatic, ipAddress }: Change, entries: { action: AuditAction; details: Prisma.InputJsonObject }[]
): Promise<void> {
  for (const { action, details } of entries) {
    await createAuditLog(tx, { userId: actorId, action, details: { ...details, ...(automatic && { automatic }) }, ipAddress })
  }
}
