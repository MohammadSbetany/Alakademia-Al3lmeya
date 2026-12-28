import { db } from '@/lib/db'
import { DATA_RULES, findBroken, findMissingRules, type BrokenRows } from '@/lib/db/queries/data-rules'

// Only for scripts/check-data.ts, so index.ts does not export it

// The audit log of many years is read more than once
const MAX_MS = 30 * 60 * 1000

export type DataLine = BrokenRows & { name: string }

/** Is everything true that must always be true in the data? It reads one state of the data, also while the site runs */
export function checkData(show: (line: DataLine) => void): Promise<void> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`
    await tx.$executeRaw`SET LOCAL statement_timeout = 0` // The site stops a query much earlier
    show({ name: 'All rules of the database are there and switched on', ...(await findMissingRules(tx)) })
    for (const rule of DATA_RULES) show({ name: rule.name, ...(await findBroken(tx, rule)) })
  }, { isolationLevel: 'RepeatableRead', timeout: MAX_MS })
}
