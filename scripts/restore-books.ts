// Brings the original book files back into the storage of the site, and makes the page files for the reader again.
// It needs the settings of the site, with the restored database, and the folder `books` of the backup storage, downloaded.
// Run it on the computer of the operator: the private key must never be on the server
import { restoreBooks } from '@/lib/backup'
import { parseStorageEnv } from '@/lib/config/env'
import { db } from '@/lib/db'
import { readDatabaseName } from '@/lib/db/queries/operations'
import { runScript } from './run-script'
import { otherSecret } from './same-secret'

const [folder, key, ...more] = process.argv.slice(2)
await runScript(async () => {
  if (!folder || !key || more.length > 0) return 'Use: npm run restore:books -- <folder with the .age files> <file with the private key>'
  // Like on a real server: without a name, the books would silently go into the folder of a developer
  const storage = parseStorageEnv({ ...process.env, NODE_ENV: 'production' })
  if (!storage.success) return `${storage.problems.join('; ')}. Nothing was changed.`
  const stop = await otherSecret()
  if (stop) return stop
  console.log(`Database: ${await readDatabaseName(db)}. Storage of the books: ${storage.data.STORAGE_DRIVER}`)
  return (await restoreBooks(folder, key)) ?? undefined
})
