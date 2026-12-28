import { cache } from 'react'
import { oneState } from '@/lib/db/one-state'
import { readyEnrollments, waitingForResult, waitingResults } from '@/lib/db/queries/grade-lists'
import { fillText, messages } from '@/lib/i18n'

// 13.6: the numbers on the admin dashboard, counted by the same functions as the lists. The page has checked that the user is an admin

const texts = messages.grades

// cache(): the main page shows each number twice, and counts it once
export const readyCount = cache(async () =>
  new Set((await oneState((tx) => readyEnrollments(tx, new Date()))).map((e) => e.offering.id)).size)
export const pendingCount = cache(async () => (await oneState((tx) => waitingResults(tx, new Date()))).length)
export const decisionCount = cache(async () => (await oneState((tx) => waitingForResult(tx, new Date()))).length)

export async function ReadyCount() {
  return fillText(texts.readyCount, { count: await readyCount() })
}

export async function PendingCount() {
  return fillText(texts.pendingCount, { count: await pendingCount() })
}

export async function DecisionCount() {
  return fillText(texts.decisionsCount, { count: await decisionCount() })
}
