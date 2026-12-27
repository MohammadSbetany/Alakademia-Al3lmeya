import { parseEnv } from '@/lib/config/env'
import { db } from '@/lib/db'

/**
 * Checks the environment, runs the script and closes the database.
 * The script returns why it did nothing, or nothing when it worked.
 */
export async function runScript(main: () => Promise<string | void>): Promise<void> {
  const env = parseEnv(process.env)
  if (!env.success) return fail(env.error)
  try {
    const problem = await main()
    if (problem) fail(problem)
  } catch (error) {
    // The message of a database error can hold the values that were sent, so only its kind is shown
    const { code, name } = error as { code?: string; name?: string }
    fail(`Failed: ${code ?? name}. Check that the database is running and migrated.`)
  } finally {
    await db.$disconnect()
  }
}

// Not process.exit(): it can cut off output that is not written yet
function fail(message: string): void {
  console.error(message)
  process.exitCode = 1
}
