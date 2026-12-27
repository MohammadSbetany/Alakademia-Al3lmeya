// Production seed: the first admin, from ADMIN_NAME, ADMIN_PHONE and ADMIN_ID_NUMBER
import { createFirstAdmin } from '@/lib/accounts'
import { printResult } from '../scripts/admin-output'
import { runScript } from '../scripts/run-script'
import { otherSecret } from '../scripts/same-secret'

const VARIABLES = ['ADMIN_NAME', 'ADMIN_PHONE', 'ADMIN_ID_NUMBER'] as const

await runScript(async () => {
  const missing = VARIABLES.filter((name) => !process.env[name]?.trim())
  if (missing.length > 0) return `Missing: ${missing.join(', ')}. Nothing was saved.`
  const stop = await otherSecret()
  if (stop) return stop

  return printResult(
    await createFirstAdmin({
      fullName: process.env.ADMIN_NAME!,
      phoneNumber: process.env.ADMIN_PHONE!,
      idNumber: process.env.ADMIN_ID_NUMBER!,
    })
  )
})
