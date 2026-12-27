import { parseEnv } from '@/lib/config/env'
import { hideErrorDetails } from '@/lib/security/log-error'

/** In development there is no real data, and the whole error helps */
export function protectLog() {
  if (process.env.NODE_ENV === 'production') hideErrorDetails(console)
}

export function validateEnvOrExit() {
  const result = parseEnv(process.env)
  if (result.success) return

  console.error(result.error)
  // Throwing is not enough: Next.js keeps running and answers with status 500
  process.exit(1)
}
