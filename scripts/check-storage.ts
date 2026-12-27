// Deployment check: writes, reads and removes a test file in the storage of the book files.
// Messages name the step and the code of the failure, never a key, a path or an address
import { env } from '@/lib/config/env'
import { bookStorage, checkStorage } from '@/lib/storage'
import { runScript } from './run-script'

await runScript(async () => {
  const problem = await checkStorage(bookStorage)
  if (problem) return `The storage check failed while ${problem}`
  console.log(`The storage works (${env.STORAGE_DRIVER}): a test file was written, read and removed.`)
})
