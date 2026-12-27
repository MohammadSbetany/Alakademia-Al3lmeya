import type { Instrumentation } from 'next'
import { countError } from '@/lib/operations/error-count'
import { isInsideNext } from '@/lib/security/log-error'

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
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  // A request made by hand is no error of the server: a visitor must not start the alarm
  if (request.method === 'POST' && isInsideNext(error)) return
  countError()
  console.error(`The error was in the ${context.routeType} ${context.routePath} (${request.method})`)
}
