import { fail, type Outcome, type RefusedRecord } from '@/lib/academics/change'
import { cleanText, isBlank, lengthOf } from '@/lib/question-bank/text'

export const MAX_INTRO_ANSWER = 1000

/** One entry for every question that the page showed, also without an answer, so that a changed list is noticed (18.5) */
export type IntroAnswerInput = { id: string; text: string | null; boxes: number[] }
export type IntroAnswer = { questionId: string; text: string | null; boxes: number[] }
type Question = { id: string; type: 'OPEN' | 'CHECKBOXES'; boxes: string[]; required: boolean }

/** 18.3 to 18.6. `refused`: the questions that the page marks */
export function checkIntroAnswers(questions: Question[], input: IntroAnswerInput[]): Outcome<IntroAnswer[]> {
  const same = questions.length === input.length && questions.every((q, i) => q.id === input[i].id)
  if (!same) return fail('academics.staleData')

  const answers: IntroAnswer[] = []
  const refused: RefusedRecord[] = []
  for (const [i, { id, type, boxes: choices, required }] of questions.entries()) {
    let answer: IntroAnswer | null
    if (type === 'OPEN') {
      const text = cleanText(input[i].text ?? '')
      if (text.includes('\0') || !text.isWellFormed()) return fail('academics.staleData') // The database refuses it
      if (lengthOf(text) > MAX_INTRO_ANSWER) {
        refused.push({ id, error: 'examIntroAnswers.tooLong' })
        continue
      }
      answer = isBlank(text) ? null : { questionId: id, text, boxes: [] }
    } else {
      const boxes = [...new Set(input[i].boxes)].sort((a, b) => a - b)
      if (boxes.some((box) => !(box in choices))) return fail('academics.staleData')
      answer = boxes.length === 0 ? null : { questionId: id, text: null, boxes }
    }
    if (answer) answers.push(answer)
    else if (required) refused.push({ id, error: 'examIntroAnswers.missing' })
  }
  return refused.length > 0 ? { ...fail(refused[0].error), refused } : { success: true, data: answers }
}
