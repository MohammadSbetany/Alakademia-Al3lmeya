// Test data for development: npm run seed:dev. The data itself is in scripts/dev-seed/
import { env } from '@/lib/config/env'
import { seedAll } from './dev-seed/index'
import { refusedDatabase } from './dev-seed/local'
import { SeedError } from './dev-seed/tools'
import { runScript } from './run-script'
import { otherSecret } from './same-secret'

async function seed(): Promise<string | void> {
  const refused = refusedDatabase(env.DATABASE_URL, 'Development seed')
  if (refused) return refused
  const stop = await otherSecret()
  if (stop) return stop
  try {
    await seedAll(new Date())
  } catch (error) {
    if (error instanceof SeedError) return `The classes and students could not be added: ${error.message}`
    throw error
  }
}

if (process.env.NODE_ENV === 'production') {
  console.error('Development seed cannot run in production')
  process.exitCode = 1
} else {
  // Prisma loads a relation inside a transaction with queries side by side, and pg warns about that.
  // It says nothing to a developer who fills a test database
  process.noDeprecation = true
  await runScript(seed)
}
