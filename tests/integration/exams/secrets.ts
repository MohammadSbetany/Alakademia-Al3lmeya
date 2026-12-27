import { inspect } from 'node:util'
import { db } from '@/lib/db'

// Finds a secret in a response of a student without knowing where it could be: the test asks, changes only the
// secret in the database, and asks again. Whatever the name, the order or the address, the responses must be equal.

type Response = () => Promise<unknown>
const whole = { depth: null, maxArrayLength: null, maxStringLength: null, showHidden: false } as const

/** Everything that this response contains, also in a Map or an error */
async function textOf(response: Response): Promise<string> {
  try {
    return inspect(await response(), whole)
  } catch (error) {
    return `thrown: ${inspect(error, whole)}`
  }
}

async function isEqualAfter(change: () => Promise<unknown>, times: number, response: Response): Promise<boolean> {
  const all = new Set([await textOf(response)])
  for (let i = 0; i < times; i++) {
    await change()
    all.add(await textOf(response))
  }
  return all.size === 1
}

/** Gives every question another correct answer and another difficulty, and nothing else */
const otherAnswers = () => db.$transaction([
  db.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`,
  db.$executeRaw`UPDATE answer_keys SET correct_key = correct_key % 4 + 1, difficulty = CASE difficulty
    WHEN 'EASY' THEN 'MEDIUM'::"Difficulty" WHEN 'MEDIUM' THEN 'HARD' ELSE 'EASY' END`,
  db.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`,
])

/** Gives every question of an exam another text, other options and other points */
const otherQuestions = () => db.$transaction([
  db.$executeRaw`ALTER TABLE question_versions DISABLE TRIGGER refuse_update`,
  db.$executeRaw`UPDATE question_versions SET text = text || 'x', options = ARRAY(SELECT o || 'x' FROM unnest(options) o)`,
  db.$executeRaw`ALTER TABLE question_versions ENABLE TRIGGER refuse_update`,
  db.$executeRaw`UPDATE exam_questions SET points = points + 1`,
])

/** Turns round the questions of every exam and the options of every question. Each key stays with its text */
const otherOrder = () => db.$transaction([
  db.$executeRaw`UPDATE exam_questions SET position = 1000 - position`,
  db.$executeRaw`ALTER TABLE question_versions DISABLE TRIGGER refuse_update`,
  db.$executeRaw`UPDATE question_versions SET
    options = ARRAY(SELECT o FROM unnest(options) WITH ORDINALITY u (o, i) ORDER BY i DESC),
    option_keys = ARRAY(SELECT o FROM unnest(option_keys) WITH ORDINALITY u (o, i) ORDER BY i DESC)`,
  db.$executeRaw`ALTER TABLE question_versions ENABLE TRIGGER refuse_update`,
])

/** For every response to a student before the results are visible (12.5). 12 changes give each pair of values once */
export const hidesAnswers = (response: Response) => isEqualAfter(otherAnswers, 12, response)

/** Also for every response before the student starts (12.5) */
export const hidesQuestions = (response: Response) => isEqualAfter(otherQuestions, 1, response)

/** For every response to a student in a shuffled exam before the results are visible (exam-taking 13.4) */
export const hidesOrder = (response: Response) => isEqualAfter(otherOrder, 1, response)
