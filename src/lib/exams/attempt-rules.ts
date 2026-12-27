import { createHash, randomInt } from 'node:crypto'
import type { StudentOption } from '@/lib/db/queries/exam-view'

// Pure functions: the order of an attempt, and the sign that its content changed

/** Every order is equally likely. `sort(() => Math.random() - 0.5)` would not be */
export function shuffled<T>(items: T[]): T[] {
  const list = [...items]
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex')

/** 4.6: the same for this attempt on every device, also for a question that is added later. A correction keeps the keys */
function optionsOf(seed: string | null, questionId: string, options: StudentOption[]): StudentOption[] {
  if (seed === null) return options
  return options
    .map((option) => ({ option, at: digest(`${seed}:${questionId}:${option.key}`) }))
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map(({ option }) => option)
}

export type AttemptOrder = { questionOrder: string[]; optionSeed: string | null }
type Orderable = { id: string; options: StudentOption[]; addedAt: Date }

/** 4.6, 8.3, 8.4: the order of the start, then what came later by its time. A returned question is in its old place by itself */
export function inOrder<Q extends Orderable>(
  { questionOrder, optionSeed }: AttemptOrder,
  questions: Q[]
): (Omit<Q, 'addedAt'> & { added: boolean })[] {
  const places = new Map(questionOrder.map((id, i) => [id, i]))
  const placeOf = (q: Q) => places.get(q.id) ?? questionOrder.length
  return [...questions]
    // Several with the same time: by the random ID, not by the order of the exam (13.4)
    .sort((a, b) => placeOf(a) - placeOf(b) || a.addedAt.getTime() - b.addedAt.getTime() || (a.id < b.id ? -1 : 1))
    .map(({ addedAt: _, ...q }) => ({ ...q, options: optionsOf(optionSeed, q.id, q.options), added: !places.has(q.id) }))
}

type ContentRow = { id: string; points: string; textCorrectedAt: Date | null }

/** 8.1, 8.5: changes exactly when the student must see something new. By ID, so it says nothing about the order */
export function contentTag(rows: ContentRow[]): string {
  const lines = rows.map((row) => `${row.id} ${row.points} ${row.textCorrectedAt?.getTime() ?? ''}`)
  return digest(lines.sort().join('\n')).slice(0, 16)
}
