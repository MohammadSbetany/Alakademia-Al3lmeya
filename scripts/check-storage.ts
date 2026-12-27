// Deployment check: writes, reads and removes a test file in the storage of the book files.
// Messages name the step and the code of the failure, never a key, a path or an address
import { randomUUID } from 'node:crypto'
import { env } from '@/lib/config/env'
import { bookStorage, StorageError } from '@/lib/storage'
import { runScript } from './run-script'

await runScript(async () => {
  const bytes = new TextEncoder().encode(`storage check ${randomUUID()}`)
  const key = `storage-check-${randomUUID()}.txt`
  let step = 'writing'
  let written = false
  try {
    const storage = bookStorage()
    await storage.put(key, bytes)
    written = true

    step = 'reading'
    const { body } = await storage.open(key)
    if (!Buffer.from(await new Response(body).arrayBuffer()).equals(bytes)) throw new StorageError('OTHER_CONTENT')

    step = 'removing'
    await storage.remove(key)
    written = false
    if ((await storage.size(key)) !== null) throw new StorageError('STILL_THERE')
  } catch (error) {
    // The first failure is the one to report, also when the removal fails too
    if (written) await bookStorage().remove(key).catch(() => {})
    const code = error instanceof StorageError ? error.code : 'FAILED'
    return `The storage check failed while ${step} the test file: ${code}`
  }
  console.log(`The storage works (${env.STORAGE_DRIVER}): a test file was written, read and removed.`)
})
