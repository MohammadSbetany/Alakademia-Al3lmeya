import { Readable } from 'node:stream'
import type { PrismaClient } from '@/generated/prisma/client'
import { countRows, exportSnapshot, findBackupNotes, saveBackupNote } from '@/lib/db/queries/backup'
import { errorCode, Refusal } from '@/lib/operations/deploy-database'
import { createStorage, type BookStorage } from '@/lib/storage'
import { saveBooks } from './books'
import { readBackupEnv, type BackupEnv, type Env } from './env'
import { connect, startProgram } from './postgres'
import { sendEncrypted } from './upload'

/** The counting holds a lock on every table. A migration that waits for one would let pg_dump wait too, forever */
const LOCK_WAIT = '30s'

type Options = { say?: (line: string) => void; now?: Date }

/**
 * Saves the database and the new book files, encrypted, in the storage of the backups. Returns the reason when a step failed.
 * Then no unfinished file has the name of a backup, and the time for the alarm is not saved.
 */
export async function saveBackup(env: Env, { say = console.log, now = new Date() }: Options = {}): Promise<string | null> {
  let step = ''
  const start = (name: string) => {
    step = name
    say(`${name} ...`)
  }
  try {
    start('1. Settings')
    const config = readBackupEnv(env)
    const backups = createStorage(config.backups)
    await connect('BACKUP_DATABASE_URL', config.databaseUrl, async (client) => {
      start('2. Database')
      const bytes = await saveDatabase(client, config, backups, now)
      say(`   ${bytes} bytes, encrypted`)
      start('3. Book files')
      const failed = await saveBooks(client, { books: createStorage(config.books), backups }, config.publicKey, now, say)
      // Without the time, the alarm tells admin (6.8). The database is safe
      if (failed > 0) throw new Refusal(`book files that were not saved: ${failed}. The database was saved`)
      start('4. Time of the backup')
      await saveBackupNote(client, 'database', bytes, now)
    })
  } catch (error) {
    return `Failed in step "${step}": ${error instanceof Refusal ? error.message : errorCode(error)}`
  }
  say('The backup is complete.')
  return null
}

/** One dump, for `hourly/`, and also for `daily/` and `monthly/` when it is the first one of the day or the month (UTC) */
async function saveDatabase(client: PrismaClient, { databaseUrl, publicKey }: BackupEnv, backups: BookStorage, now: Date): Promise<number> {
  const time = now.toISOString()
  const [daily, monthly] = [`daily:${time.slice(0, 10)}`, `monthly:${time.slice(0, 7)}`]
  const known = await findBackupNotes(client, [daily, monthly])
  const notes = [daily, monthly].filter((note) => !known.includes(note))
  const files = ['hourly', ...notes.map((note) => note.split(':')[0])].map((folder) => `${folder}/${time.replace(/[:.]/g, '-')}`)

  const bytes = await client.$transaction(async (tx) => {
    const snapshot = await exportSnapshot(tx)
    const counts = await countRows(tx)
    const dump = startProgram('pg_dump', [
      // The site has no large objects. The app role could make one that the backup role may not read, and stop every backup
      '--format=custom', '--no-owner', '--no-privileges', '--no-large-objects', `--lock-wait-timeout=${LOCK_WAIT}`, `--snapshot=${snapshot}`,
    ], databaseUrl)
    dump.input.end()
    try {
      const plain = Readable.toWeb(dump.output) as ReadableStream<Uint8Array>
      const upload = await sendEncrypted(backups, files.map((file) => `${file}.dump.age`), publicKey, plain)
      try {
        await dump.ended // A dump that stopped in the middle also ends its output
        // The counts first, so that every backup that can be seen has them
        const list = new TextEncoder().encode(JSON.stringify({ savedAt: time, counts }))
        for (const file of files) await backups.put(`${file}.json`, list)
        await upload.finish()
      } catch (error) {
        await upload.abort()
        throw error
      }
      return upload.bytes
    } finally {
      dump.stop()
    }
  }, { isolationLevel: 'RepeatableRead' })

  for (const note of notes) await saveBackupNote(client, note, bytes, now)
  return bytes
}
