// Restores a backup into an empty database. Run it on the computer of the operator: the private key must never be on the server.
// The addresses come from the environment, never from an argument: the list of running processes shows arguments
import { restoreBackup } from '@/lib/backup'
import { askValues } from './ask-values'

const [backup, key, ...more] = process.argv.slice(2)
const problem =
  !backup || !key || more.length > 0
    ? 'Use: npm run restore -- <file.dump.age> <file with the private key>'
    : await restoreBackup({ backup, key }, process.env, { ask: async (prompt) => (await askValues([{ prompt }]))?.[0] ?? null })
if (problem) {
  console.error(problem)
  process.exitCode = 1
}
