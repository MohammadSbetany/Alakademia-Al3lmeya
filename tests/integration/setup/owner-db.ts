import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { testDatabase } from './test-db'

/**
 * The test database as the owner of the tables. Only for what the site itself must not be able to do: to lock or change
 * a table, to switch off a trigger, or to prove that a trigger refuses also the owner.
 * With `npm run test:app-role`, `db` is the app role and this one is still the owner.
 */
export const ownerDb = new PrismaClient({
  // Like src/lib/db: the adapter needs UTC
  adapter: new PrismaPg({ connectionString: testDatabase().url, options: '-c TimeZone=UTC' }),
  transactionOptions: { maxWait: 5_000, timeout: 10_000 },
})
