import { db } from '@/lib/db'
import { readDatabaseName } from '@/lib/db/queries/operations'
import { askValues } from './ask-values'

/** Shows what will happen in which database, and asks to type its name (security-operations 7.7). Returns the reason to stop */
export async function confirmDatabase(what: string): Promise<string | null> {
  const name = await readDatabaseName(db)
  console.error(`Database: ${name}\n${what}`)
  const answers = await askValues([{ prompt: 'Type the name of the database to continue: ' }])
  return answers?.[0].trim() === name ? null : 'This is not the name of the database. Nothing was changed.'
}
