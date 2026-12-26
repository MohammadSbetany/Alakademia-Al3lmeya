import { parseArgs } from 'node:util'
import { createAdmin } from '@/lib/accounts'
import { printResult } from './admin-output'
import { runScript } from './run-script'

const USAGE =
  'Usage: npm run create-admin --logs-max=0 -- --name="Name" --phone="05XXXXXXXX" --id="9 digits"'

await runScript(async () => {
  const args = readArguments()
  if (!args) return USAGE
  return printResult(await createAdmin(args))
})

function readArguments() {
  try {
    const { values } = parseArgs({
      options: { name: { type: 'string' }, phone: { type: 'string' }, id: { type: 'string' } },
    })
    const { name, phone, id } = values
    if (name === undefined || phone === undefined || id === undefined) return null
    return { fullName: name, phoneNumber: phone, idNumber: id }
  } catch {
    // The error of parseArgs repeats what was typed, which can be an ID number
    return null
  }
}
