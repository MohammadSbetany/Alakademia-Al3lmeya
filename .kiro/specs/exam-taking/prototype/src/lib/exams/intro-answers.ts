import { fail, type Outcome } from '@/lib/academics/change'
import type { MessageKey } from '@/lib/i18n'
import { isBlank, lengthOf } from '@/lib/question-bank/text'

export const MAX_INTRO_TEXT = 1_000
/** One entry for every question that the page showed, also without an answer: so a changed list is noticed (18.5) */
export type IntroAnswerInput = { id: string; text: string | null; boxes: number[] }
type Question = { id: string; type: 'OPEN' | 'CHECKBOXES'; boxes: string[]; required: boolean }

/** 18.3 to 18.6. `refused`: the questions that the page marks */
export function checkIntroAnswers(
  questions: Question[], input: IntroAnswerInput[]
): Outcome<{ questionId: string; text: string | null; boxes: number[] }[]> {
  if (questions.map((q) => q.id).join() !== input.map((a) => a.id).join()) return fail('academics.staleData')
  const refused: { id: string; error: MessageKey }[] = []
  const answers = []
  for (const [i, q] of questions.entries()) {
    const text = q.type === 'OPEN' ? (input[i].text ?? '').trim() : null, boxes = q.type === 'OPEN' ? [] : [...new Set(input[i].boxes)].sort((a, b) => a - b)
    if (boxes.some((b) => b >= q.boxes.length) || (text !== null && (text.includes('\0') || !text.isWellFormed()))) return fail('academics.staleData')
    if (text !== null && lengthOf(text) > MAX_INTRO_TEXT) refused.push({ id: q.id, error: 'examIntroAnswers.tooLong' })
    else if (text === null ? boxes.length > 0 : !isBlank(text)) answers.push({ questionId: q.id, text, boxes })
    else if (q.required) refused.push({ id: q.id, error: 'examIntroAnswers.missing' })
  }
  return refused.length > 0 ? { ...fail(refused[0].error), refused } : { success: true, data: answers }
}
