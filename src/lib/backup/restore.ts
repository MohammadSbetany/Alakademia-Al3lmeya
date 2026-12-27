import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Decrypter } from 'age-encryption'
import { z } from 'zod'
import type { PrismaClient } from '@/generated/prisma/client'
import { recordAuditLog } from '@/lib/audit'
import { countRelations, countRows, deleteAllSessions, mayUseServer, type RowCounts } from '@/lib/db/queries/backup'
import { readConnection, readSecretCheck, roleExists, setSiteRights } from '@/lib/db/queries/operations'
import { errorCode, readAddress, Refusal, refuseEqual } from '@/lib/operations/deploy-database'
import { secretCheckValue } from '@/lib/operations/secret-check'
import { checkEncrypted, decryptProblem, openEncrypted, readPrivateKey } from './decrypt'
import type { Env } from './env'
import { connect, pgEnvironment, startProgram } from './postgres'

const ENDING = '.dump.age'
const NAME = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-\d{3}Z$/
const countsSchema = z.object({ counts: z.record(z.string(), z.number().int().min(0)) })

type Files = { backup: string; key: string }
type Options = {
  /** Null: no answer */
  ask: (prompt: string) => Promise<string | null>
  say?: (line: string) => void
}

/**
 * Restores a backup into an empty database, completely or not at all. Then it sets the rights and ends all sessions.
 * Returns the reason when something is wrong. It never writes into a database that has a table.
 */
export async function restoreBackup(files: Files, env: Env, { ask, say = console.log }: Options): Promise<string | null> {
  let step = ''
  const start = (name: string) => {
    step = name
    say(`${name} ...`)
  }
  let wrong: string | null = null
  try {
    start('1. Settings')
    const owner = readAddress('OWNER_DATABASE_URL', env.OWNER_DATABASE_URL)
    // Only their roles. In a rehearsal, these two can still name the database of the real site
    const app = readAddress('DATABASE_URL', env.DATABASE_URL).role
    const backup = readAddress('BACKUP_DATABASE_URL', env.BACKUP_DATABASE_URL).role
    refuseEqual(owner.role, app, backup)
    pgEnvironment(owner.url)

    start('2. The file of the backup')
    const key = await readPrivateKey(files.key)
    await checkEncrypted(files.backup, key)
    const counts = await readCounts(files.backup)
    if (!counts) say('   its .json file is not beside it, so the rows cannot be compared after the restore')

    wrong = await connect('OWNER_DATABASE_URL', owner.url, async (client) => {
      start('3. The database')
      const { role } = await readConnection(client)
      refuseEqual(role, app, backup)
      // A thief of the site knows the public key and can make a false backup, and its SQL runs as this role
      if (await mayUseServer(client)) throw new Refusal('the role of OWNER_DATABASE_URL must not be a superuser, or use files or programs of the database server')
      for (const [name, value] of [['DATABASE_URL', app], ['BACKUP_DATABASE_URL', backup]]) {
        if (!(await roleExists(client, value))) throw new Refusal(`the role of ${name} does not exist on this server`)
      }
      await refuseFull(client)
      const time = timeOf(files.backup)
      say(`   Backup:   ${time ?? 'unknown time'}`)
      say(`   Database: ${owner.database} (empty)`)
      const typed = await ask('Type the name of the database to restore the backup into it: ')
      if (typed?.trim() !== owner.database) throw new Refusal('another name was typed. Nothing was changed')
      await refuseFull(client) // Nobody knows how long the question was open

      start('4. Restore')
      await runRestore(client, files.backup, key, owner.url)

      start('5. Compare the rows')
      const different = counts ? compare(counts, await countRows(client), say) : null

      start('6. Rights, sessions and audit log')
      try {
        await client.$transaction(async (tx) => {
          await setSiteRights(tx, app, backup)
          // The backup can have a session that was ended after it, for example of a deactivated user
          await deleteAllSessions(tx)
          const backupName = path.basename(files.backup, ENDING)
          await recordAuditLog(tx, null, 'database_restored', {
            backup: NAME.test(backupName) ? backupName : null, differentTables: different,
          }, null)
        })
      } catch (error) {
        throw new Refusal(`${errorCode(error)}. The data is there, but the site has no rights yet. Drop this database, and start again with a new empty one`)
      }
      // The restore does not need the secret. But this terminal, or .env, can have the one of a developer
      const { HMAC_SECRET, HMAC_SECRET_EXTRA } = env
      const secret = await readSecretCheck(client)
      if (HMAC_SECRET && secret && secret !== secretCheckValue([HMAC_SECRET, ...(HMAC_SECRET_EXTRA || '').split(',').filter(Boolean)])) {
        say('   HMAC_SECRET is not the one of this backup. With these settings nobody could log in. Use the secrets of the real site')
      }
      say(`Lost is everything that was saved after ${time ?? 'the backup'}: submitted exams, attendance, grades.`)
      if (different === null) return 'The database is restored, but the rows were not compared, because the .json file is missing.'
      return different > 0 ? `The database is restored, but ${different} tables have another number of rows. See the list above.` : null
    })
  } catch (error) {
    return `Not restored. Failed in step "${step}": ${error instanceof Refusal ? error.message : errorCode(error)}`
  }
  if (!wrong) say('The database is restored. Next: npm run db:deploy, and then start the site.')
  return wrong
}

async function refuseFull(client: PrismaClient): Promise<void> {
  if ((await countRelations(client)) > 0) throw new Refusal('this database is not empty. Nothing was changed. Create a new empty one')
}

async function runRestore(client: PrismaClient, file: string, key: Decrypter, url: string): Promise<void> {
  // An empty name: the program takes it from its environment, like the rest of the address
  const program = startProgram('pg_restore', ['--dbname=', '--single-transaction', '--exit-on-error', '--no-owner', '--no-privileges'], url)
  program.output.resume()
  try {
    const plain = await openEncrypted(file, key)
    await pipeline(Readable.fromWeb(plain as Parameters<typeof Readable.fromWeb>[0]), program.input)
  } catch (error) {
    // When the program stopped first, the pipe breaks, and its own reason is the right one
    const stoppedFirst = ['EPIPE', 'ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE'].includes(String((error as { code?: string }).code))
    if (!stoppedFirst) program.stop()
    const reason = await program.ended.then(() => null, (refusal: unknown) => (stoppedFirst ? refusal : null))
    if ((await countRelations(client)) > 0) throw new Refusal('the restore was interrupted at its end. Drop this database, and start again with a new empty one')
    throw reason ?? decryptProblem(error)
  }
  await program.ended
}

/** The list beside the backup, with the same name. Null: it is not there */
async function readCounts(backup: string): Promise<RowCounts | null> {
  let text: string
  try {
    text = await readFile(`${backup.slice(0, backup.endsWith(ENDING) ? -ENDING.length : undefined)}.json`, 'utf8')
  } catch {
    return null
  }
  try {
    return countsSchema.parse(JSON.parse(text)).counts
  } catch {
    throw new Refusal('the .json file of the backup is damaged. Download it again, or move it away to restore without comparing')
  }
}

/** Names each table that differs. Returns how many */
function compare(before: RowCounts, now: RowCounts, say: (line: string) => void): number {
  const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort()
  const different = names.filter((name) => before[name] !== now[name])
  const rows = Object.values(now).reduce((sum, count) => sum + count, 0)
  say(`   ${names.length} tables, ${rows} rows, ${different.length} tables differ`)
  for (const name of different) {
    // The file is not signed, so a name in it can be anything
    say(`   ${/^\w{1,63}$/.test(name) ? name : 'another table'}: ${before[name] ?? 'no table'} in the backup, ${now[name] ?? 'no table'} now`)
  }
  return different.length
}

/** From the name that `npm run backup` gives */
function timeOf(backup: string): string | null {
  const parts = NAME.exec(path.basename(backup, ENDING))
  return parts && `${parts[1]} ${parts[2]}:${parts[3]} UTC`
}
