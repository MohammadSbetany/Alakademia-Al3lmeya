import { z } from 'zod'
import { db } from '@/lib/db'
import { bankPage, countQuestions, findBankQuestion, findBanks, findVersions, type Viewer } from '@/lib/db/queries/question-bank'
import { readBankView } from './filter'

// What the pages of the bank show. Every query has the right of the viewer inside (14.3)

const isId = (value: string) => z.uuid().safeParse(value).success

export const getBanks = (viewer: Viewer) => findBanks(db, viewer)

/** Null: a wrong ID, or a bank that this teacher may not see */
export async function getBankPage(viewer: Viewer, subjectId: string, query: Record<string, unknown>, search: string) {
  if (!isId(subjectId)) return null
  const [bank] = await findBanks(db, viewer, subjectId)
  if (!bank) return null
  const view = readBankView(query)
  const { page, ...filter } = view
  const found = await bankPage(db, subjectId, { ...filter, search }, viewer, { page, now: new Date() })
  // 2.8: hidden questions count too
  const empty = found.total === 0 && (await countQuestions(db, subjectId)) === 0
  return { ...found, bank, view: { ...view, page: found.page }, empty }
}

/** Null as for the bank, also for a question of another subject than the one in the address */
export async function getQuestionPage(viewer: Viewer, subjectId: string, questionId: string) {
  if (!isId(subjectId) || !isId(questionId)) return null
  const question = await findBankQuestion(db, questionId, viewer, new Date())
  if (question?.subject.id !== subjectId) return null
  return { question, versions: await findVersions(db, questionId, viewer) }
}
