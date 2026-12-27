import { expect } from 'vitest'
import type { Outcome } from '@/lib/academics'
import { db } from '@/lib/db'
import type { SaveOutcome } from '@/lib/question-bank'
import { codes } from '../academics/world'

// What the tests of the question bank and of the Word files share

/** 'saved', the error, or why another question stops the save */
export const resultOf = (outcome: SaveOutcome<unknown>): string =>
  'reason' in outcome ? outcome.reason : codes(outcome as Outcome<unknown>)

/** The data of an answer that must be saved */
export function dataOf<T>(outcome: SaveOutcome<T>): T {
  if (!outcome.success) throw new Error(`not saved: ${resultOf(outcome)}`)
  return outcome.data
}

/** All rows that these operations can change */
export const bankRows = async () => ({
  questions: await db.question.findMany({ orderBy: { id: 'asc' } }),
  versions: await db.questionVersion.findMany({ orderBy: [{ questionId: 'asc' }, { number: 'asc' }] }),
  keys: await db.answerKey.findMany({ orderBy: [{ questionId: 'asc' }, { number: 'asc' }] }),
  imports: await db.questionImport.findMany({ orderBy: { id: 'asc' } }),
  previews: await db.importPreview.findMany({ orderBy: { id: 'asc' } }),
  exams: await db.examQuestion.findMany({ orderBy: { id: 'asc' } }),
  audit: await db.auditLog.findMany({ orderBy: { id: 'asc' } }),
})

/** Runs something that must change nothing, and returns its answer */
export async function bankUnchanged<T>(run: () => Promise<T>): Promise<T> {
  const before = await bankRows()
  const answer = await run()
  expect(await bankRows()).toEqual(before)
  return answer
}
