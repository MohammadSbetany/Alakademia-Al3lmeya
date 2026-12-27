import { inspect } from 'node:util'
import { isValidElement } from 'react'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { ownerDb } from '../setup/owner-db'

// Finds a secret in a response of a student without knowing where it could be: the test asks, changes only the
// secret in the database, and asks again. Whatever the name, the order or the address, the responses must be equal.

type Ask = () => Promise<unknown>
const whole = { depth: null, maxArrayLength: null, maxStringLength: null, showHidden: false } as const

/** Everything that this response contains, also in a Map or an error */
async function textOf(ask: Ask): Promise<string> {
  let answer: unknown
  try {
    answer = await ask()
  } catch (error) {
    return `thrown: ${inspect(error, whole)}`
  }
  if (isValidElement(answer)) throw new Error('Render the page to HTML first: its parts have not read their data yet')
  // inspect() does not show the body
  if (answer instanceof Response) return inspect([answer.status, [...answer.headers], await answer.text()], whole)
  return inspect(answer, whole)
}

/** Also for the secrets of the grades (tests/integration/grades/secrecy.test.ts) */
export async function isEqualAfter(changes: (() => Promise<unknown>)[], ask: Ask): Promise<boolean> {
  const all = new Set([await textOf(ask)])
  for (const change of changes) {
    await change()
    all.add(await textOf(ask))
  }
  return all.size === 1
}

const changeKeys = (set: Prisma.Sql) => () => ownerDb.$transaction([
  ownerDb.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`,
  ownerDb.$executeRaw`UPDATE answer_keys SET ${set}`,
  ownerDb.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`,
])
/** Gives every question another correct answer and another difficulty, and nothing else */
const otherAnswers = changeKeys(Prisma.sql`correct_key = correct_key % 4 + 1, difficulty = CASE difficulty
  WHEN 'EASY' THEN 'MEDIUM'::"Difficulty" WHEN 'MEDIUM' THEN 'HARD' ELSE 'EASY' END`)
/** Each question for itself. Otherwise a number of right answers can stay the same */
const mixedAnswers = changeKeys(Prisma.sql`correct_key = 1 + floor(random() * 4),
  difficulty = (enum_range(NULL::"Difficulty"))[1 + floor(random() * 3)::int]`)

/** Gives every question of an exam another text, other options and other points */
const otherQuestions = () => ownerDb.$transaction([
  ownerDb.$executeRaw`ALTER TABLE question_versions DISABLE TRIGGER refuse_update`,
  ownerDb.$executeRaw`UPDATE question_versions SET text = text || 'x', options = ARRAY(SELECT o || 'x' FROM unnest(options) o)`,
  ownerDb.$executeRaw`ALTER TABLE question_versions ENABLE TRIGGER refuse_update`,
  ownerDb.$executeRaw`UPDATE exam_questions SET points = points + 1`,
])

/** Turns round the questions of every exam and the options of every question. Each key stays with its text */
const otherOrder = () => ownerDb.$transaction([
  ownerDb.$executeRaw`UPDATE exam_questions SET position = 1000 - position`,
  ownerDb.$executeRaw`ALTER TABLE question_versions DISABLE TRIGGER refuse_update`,
  ownerDb.$executeRaw`UPDATE question_versions SET
    options = ARRAY(SELECT o FROM unnest(options) WITH ORDINALITY u (o, i) ORDER BY i DESC),
    option_keys = ARRAY(SELECT o FROM unnest(option_keys) WITH ORDINALITY u (o, i) ORDER BY i DESC)`,
  ownerDb.$executeRaw`ALTER TABLE question_versions ENABLE TRIGGER refuse_update`,
])

/** For every response to a student before the results are visible (12.5). 12 changes give each pair of values once */
export const hidesAnswers = (ask: Ask) =>
  isEqualAfter([...Array(12).fill(otherAnswers), ...Array(12).fill(mixedAnswers)], ask)

/** Also for every response before the student starts (12.5) */
export const hidesQuestions = (ask: Ask) => isEqualAfter([otherQuestions], ask)

/** For every response to a student in a shuffled exam before the results are visible (exam-taking 13.4) */
export const hidesOrder = (ask: Ask) => isEqualAfter([otherOrder], ask)
