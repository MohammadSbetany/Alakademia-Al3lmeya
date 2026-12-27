// Test data for development: npm run seed:dev. The data itself is in scripts/dev-seed/
import { env } from '@/lib/config/env'
import { seedAll } from './dev-seed/index'
import { SeedError } from './dev-seed/tools'
import { runScript } from './run-script'
import { otherSecret } from './same-secret'

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
// A server can also have its real database on localhost, so the name counts too
const SAFE_NAME = /^\/(alakademia_dev|alakademia_test\w*)$/

async function seed(): Promise<string | void> {
  // The test accounts are public and work without a password, so they must never reach a database on another computer
  const url = new URL(env.DATABASE_URL)
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has('host')) {
    return 'Development seed runs only on a database of this computer (localhost)'
  }
  if (!SAFE_NAME.test(url.pathname)) {
    return 'Development seed runs only on alakademia_dev or a database whose name starts with alakademia_test'
  }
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
