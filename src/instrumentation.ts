import type { Instrumentation } from 'next'
import { countError } from '@/lib/operations/error-count'

// Next.js runs register() once when the server starts
export async function register() {
  // Separate file: process.exit does not exist in the Edge runtime
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { checkDatabaseOrExit, protectLog, startAlarmChecks, startCleanup, validateEnvOrExit } = await import('./instrumentation-node')
    protectLog()
    validateEnvOrExit()
    await checkDatabaseOrExit()
    startCleanup()
    startAlarmChecks()
  }
}

/** Next.js has printed the error already. This adds where it happened, without the values in the address. */
export const onRequestError: Instrumentation.onRequestError = (_error, request, context) => {
  countError()
  console.error(`The error was in the ${context.routeType} ${context.routePath} (${request.method})`)
}
