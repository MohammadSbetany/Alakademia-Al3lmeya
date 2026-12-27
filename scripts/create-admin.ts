import { parseArgs } from 'node:util'
import { createAdmin, type NewAdmin } from '@/lib/accounts'
import { printResult } from './admin-output'
import { askValues } from './ask-values'
import { runScript } from './run-script'
import { otherSecret } from './same-secret'

const USAGE =
  'Usage: npm run create-admin (it asks for the values). For scripts: -- --name=... --phone=... --id=...'

const QUESTIONS = [
  { field: 'fullName', option: 'name', prompt: 'Full name: ' },
  { field: 'phoneNumber', option: 'phone', prompt: 'Phone number (05XXXXXXXX): ' },
  { field: 'idNumber', option: 'id', prompt: 'ID number (9 digits, hidden on a terminal): ', secret: true },
] as const

await runScript(async () => {
  const given = readArguments()
  if (!given) return USAGE
  // Before the questions. The admin could not log in, and nobody would notice an ID number that is already used
  const stop = await otherSecret()
  if (stop) return stop

  const missing = QUESTIONS.filter(({ option }) => given[option] === undefined)
  const answers = missing.length > 0 ? await askValues(missing) : []
  if (!answers) return 'The input ended before all values were given. Nothing was saved.'

  const admin = {} as NewAdmin
  for (const { field, option } of QUESTIONS) admin[field] = given[option] ?? answers.shift()!
  return printResult(await createAdmin(admin))
})

function readArguments() {
  try {
    return parseArgs({
      options: { name: { type: 'string' }, phone: { type: 'string' }, id: { type: 'string' } },
    }).values
  } catch {
    // The error of parseArgs repeats what was typed, which can be an ID number
    return null
  }
}
