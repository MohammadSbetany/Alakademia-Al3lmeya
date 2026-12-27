// Saves the database and the new book files, encrypted, in the storage of the backups. A scheduler starts it every hour.
// All settings come from the environment, never from an argument: the list of running processes shows arguments
import { saveBackup } from '@/lib/backup'

const problem = await saveBackup(process.env)
if (problem) {
  console.error(problem)
  process.exitCode = 1
}
