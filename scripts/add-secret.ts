// Puts a new secret around HMAC_SECRET while the site is stopped. All secrets come from the environment, never from an
// argument: the list of running processes and the history of the terminal show arguments
import { addSecret } from '@/lib/operations/add-secret'
import { errorCode } from '@/lib/operations/deploy-database'
import { confirmDatabase } from './confirm-database'
import { runScript } from './run-script'

await runScript(async () => {
  if (process.argv.length > 2) return 'Usage: npm run add-secret (without anything behind it). The secret goes into HMAC_SECRET_EXTRA.'

  const stop = await confirmDatabase(
    'The site must be stopped. All accounts get new values, and everybody must log in again. Make a backup before.'
  )
  if (stop) return stop
  try {
    const result = await addSecret()
    if (!result.success) return `${result.error}. Nothing was changed.`
    console.log(`${result.accounts} accounts use the new secret now. All sessions are ended.`)
    console.log('Save HMAC_SECRET_EXTRA in the same two safe places as HMAC_SECRET. Then start the site with exactly this HMAC_SECRET_EXTRA.')
  } catch (error) {
    // When the connection breaks in the last moment, only the database knows whether the change was saved
    return `Failed: ${errorCode(error)}. Either everything was changed or nothing. Run the command again: it says so.`
  }
})
