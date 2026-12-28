import { db } from '@/lib/db'
import { readDatabaseName } from '@/lib/db/queries/operations'
import { askValues, type Question } from './ask-values'

export const OTHER_DATABASE = 'This is not the name of the database. Nothing was changed.'

/** Shows what will happen in which database (security-operations 7.7). `question` asks to type its name, and stops after a wrong one */
export async function showDatabase(what: string): Promise<{ name: string; question: Question }> {
  const name = await readDatabaseName(db)
  console.error(`Database: ${name}\n${what}`)
  return { name, question: { prompt: 'Type the name of the database to continue: ', stopUnless: name } }
}

/** The same, and asks. Returns the reason to stop */
export async function confirmDatabase(what: string): Promise<string | null> {
  const { name, question } = await showDatabase(what)
  const answers = await askValues([question])
  return answers?.[0].trim() === name ? null : OTHER_DATABASE
}
