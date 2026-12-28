// Creates the first admin of an empty site, or another one. The ID number is never in a file or shown
import { parseArgs } from 'node:util'
import { createAdmin, createFirstAdmin, type NewAdmin } from '@/lib/accounts'
import { db } from '@/lib/db'
import { countAdmins } from '@/lib/db/queries/users'
import { printResult } from './admin-output'
import { askValues } from './ask-values'
import { OTHER_DATABASE, showDatabase } from './confirm-database'
import { runScript } from './run-script'
import { otherSecret } from './same-secret'

const USAGE =
  'Usage: npm run create-admin (it asks for the values). For scripts: -- --database=... --name=... --phone=... and the ID number through stdin: npm prints every option'
const FIRST = 'This creates the FIRST admin: the site has no admin yet.'
const ANOTHER = 'This creates ANOTHER admin: the site already has at least one.'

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

  const isFirst = (await countAdmins(db)) === 0
  const { name, question } = await showDatabase(isFirst ? FIRST : ANOTHER)
  if (given.database !== undefined && given.database !== name) return OTHER_DATABASE

  const missing = QUESTIONS.filter(({ option }) => given[option] === undefined)
  // The name of the database first, so nobody types an ID number for the wrong one
  const questions = given.database === undefined ? [question, ...missing] : missing
  const answers = questions.length > 0 ? await askValues(questions) : []
  if (!answers) return 'The input ended before all values were given. Nothing was saved.'
  if (given.database === undefined && answers.shift()!.trim() !== name) return OTHER_DATABASE

  const admin = {} as NewAdmin
  for (const { field, option } of QUESTIONS) admin[field] = given[option] ?? answers.shift()!
  // createFirstAdmin() counts again under a lock: of two first admins at the same moment, one is refused
  return printResult(await (isFirst ? createFirstAdmin(admin) : createAdmin(admin)))
})

function readArguments() {
  try {
    return parseArgs({
      options: { database: { type: 'string' }, name: { type: 'string' }, phone: { type: 'string' }, id: { type: 'string' } },
    }).values
  } catch {
    // The error of parseArgs repeats what was typed, which can be an ID number
    return null
  }
}
