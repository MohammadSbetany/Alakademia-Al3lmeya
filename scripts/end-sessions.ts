// Ends all sessions, or those of one role. The site can go on running
import { parseArgs } from 'node:util'
import { Role } from '@/generated/prisma/enums'
import { endSessions } from '@/lib/operations/end-sessions'
import { confirmDatabase } from './confirm-database'
import { runScript } from './run-script'

const USAGE = 'Usage: npm run end-sessions, or npm run end-sessions -- --role=STUDENT (or TEACHER, ADMIN). Nothing was changed.'

await runScript(async () => {
  const role = readRole()
  if (role === null) return USAGE

  const stop = await confirmDatabase(`${role ? `Every ${role}` : 'Everybody'} must log in again. The answers of a running exam stay, but its time goes on.`)
  if (stop) return stop
  console.log(`${await endSessions(role)} sessions are ended.`)
})

/** Undefined: all roles. Null: a mistake. It is never repeated, because it can be anything */
function readRole(): Role | undefined | null {
  // Without the first `--`, npm keeps the option for itself, and all sessions would end
  if (process.env.npm_config_role !== undefined) return null
  try {
    const { role } = parseArgs({ options: { role: { type: 'string' } } }).values
    if (role === undefined) return undefined
    return Object.values(Role).find((name) => name === role) ?? null
  } catch {
    return null
  }
}
