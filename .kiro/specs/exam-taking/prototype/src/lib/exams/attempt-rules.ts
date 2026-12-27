import { createHash, randomInt } from 'node:crypto'
import type { StudentOption } from '@/lib/db/queries/exam-view'

/** Every order is equally likely. `sort(() => Math.random() - 0.5)` would not be */
export function shuffled<T>(items: T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1);[a[i], a[j]] = [a[j], a[i]] }
  return a
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex')

/** 4.6: the same for this attempt on every device, also for a question that is added later. Keys stay with their option in a correction */
const optionsOf = (seed: string | null, questionId: string, options: StudentOption[]): StudentOption[] => seed === null ? options
  : options.map((o) => ({ o, at: digest(`${seed}:${questionId}:${o.key}`) })).sort((a, b) => (a.at < b.at ? -1 : 1)).map((x) => x.o)

export type AttemptOrder = { questionOrder: string[]; optionSeed: string | null }
/** 4.6, 8.3, 8.4: the order of the start, then what came later by its time. A returned question is in its old place by itself */
export function inOrder<Q extends { id: string; options: StudentOption[]; addedAt: Date }>(attempt: AttemptOrder, questions: Q[]): (Omit<Q, 'addedAt'> & { added: boolean })[] {
  const place = new Map(attempt.questionOrder.map((id, i) => [id, i]))
  const last = attempt.questionOrder.length
  return questions
    // Several with the same time: by the random ID, not by the order of the exam (13.4)
    .sort((a, b) => (place.get(a.id) ?? last) - (place.get(b.id) ?? last) || a.addedAt.getTime() - b.addedAt.getTime() || (a.id < b.id ? -1 : 1))
    .map(({ addedAt: _, ...q }) => ({ ...q, options: optionsOf(attempt.optionSeed, q.id, q.options), added: !place.has(q.id) }))
}

type ContentRow = { id: string; points: string; textCorrectedAt: Date | null }
/** 8.1, 8.5: changes exactly when the student must see something new. By ID, so it says nothing about the order */
export const contentTag = (rows: ContentRow[]): string =>
  digest(rows.map((r) => `${r.id} ${r.points} ${r.textCorrectedAt?.getTime() ?? ''}`).sort().join('\n')).slice(0, 16)
