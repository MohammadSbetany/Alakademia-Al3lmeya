// Brings the original book files back into the storage of the site, and makes the page files for the reader again.
// It needs the settings of the site, with the restored database, and the folder `books` of the backup storage, downloaded.
// Run it on the computer of the operator: the private key must never be on the server
import { restoreBooks } from '@/lib/backup'
import { runScript } from './run-script'

const [folder, key, ...more] = process.argv.slice(2)
await runScript(async () => {
  if (!folder || !key || more.length > 0) return 'Use: npm run restore:books -- <folder with the .age files> <file with the private key>'
  return (await restoreBooks(folder, key)) ?? undefined
})
