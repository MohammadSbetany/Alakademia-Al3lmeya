import type { Role } from '@/generated/prisma/client'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { deleteSessionsOfRole, stopNewSessions } from '@/lib/db/queries/operations'

// Only for scripts/end-sessions.ts, so index.ts does not export it

/** Ends all sessions, or those of one role (design §7.3). Everybody can log in again at once. Returns how many ended */
export function endSessions(role?: Role): Promise<number> {
  return db.$transaction(async (tx) => {
    await stopNewSessions(tx)
    const count = await deleteSessionsOfRole(tx, role)
    await recordAuditLog(tx, null, 'all_sessions_ended', { role: role ?? null, count }, null)
    return count
  }, { isolationLevel: 'ReadCommitted' })
}
