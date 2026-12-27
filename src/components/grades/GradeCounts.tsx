import { db } from '@/lib/db'
import { readyEnrollments, waitingForResult, waitingResults } from '@/lib/db/queries/grade-lists'
import { fillText, messages } from '@/lib/i18n'

// 13.6: the numbers on the admin dashboard, counted by the same functions as the lists. The page has checked that the user is an admin

const texts = messages.grades

export async function ReadyCount() {
  const offerings = new Set((await readyEnrollments(db, new Date())).map((e) => e.offering.id))
  return fillText(texts.readyCount, { count: offerings.size })
}

export async function PendingCount() {
  return fillText(texts.pendingCount, { count: (await waitingResults(db, new Date())).length })
}

export async function DecisionCount() {
  return fillText(texts.decisionsCount, { count: (await waitingForResult(db, new Date())).length })
}
