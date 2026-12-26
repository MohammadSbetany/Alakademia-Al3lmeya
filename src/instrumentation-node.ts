import { parseEnv } from '@/lib/config/env'

export function validateEnvOrExit() {
  const result = parseEnv(process.env)
  if (result.success) return

  console.error(result.error)
  // Throwing is not enough: Next.js keeps running and answers with status 500
  process.exit(1)
}
