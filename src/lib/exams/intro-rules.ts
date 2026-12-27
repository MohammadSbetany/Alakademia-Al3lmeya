import type { IntroType } from '@/generated/prisma/client'
import type { MessageKey } from '@/lib/i18n'
import { cleanText, isBlank, lengthOf, MAX_OPTION, MAX_TEXT } from '@/lib/question-bank/text' // Not the index: also for students

// Questions before the exam (Requirement 16). Pure. Nothing here has points or a correct answer, so no function for
// the questions of an exam accepts one of these, and the other way round

export type IntroContent = { type: IntroType; text: string; boxes: string[]; required: boolean }

export const MAX_INTRO = 10
const MAX_BOXES = 10

/** 16.4 in its order, or the cleaned question */
export function checkIntro(input: IntroContent): { ok: true; content: IntroContent } | { ok: false; error: MessageKey } {
  const { type, required } = input
  const text = cleanText(input.text)
  const boxes = type === 'OPEN' ? [] : input.boxes.map(cleanText)
  // The form allows no more boxes, and PostgreSQL cannot store these texts
  const impossible = boxes.length > MAX_BOXES || [text, ...boxes].some((t) => t.includes('\0') || !t.isWellFormed())
  if (impossible) return { ok: false, error: 'academics.staleData' }
  if (isBlank(text)) return { ok: false, error: 'questionBank.textRequired' }
  if (type === 'CHECKBOXES' && (boxes.length === 0 || boxes.some(isBlank))) return { ok: false, error: 'examIntro.boxRequired' }
  if (lengthOf(text) > MAX_TEXT || boxes.some((box) => lengthOf(box) > MAX_OPTION)) return { ok: false, error: 'questionBank.tooLong' }
  return { ok: true, content: { type, text, boxes, required } }
}

/** `boxes`: the places of the ticked boxes, from 0 */
export type IntroAnswer = { text: string; boxes: number[] }

/** 16.3, for the start of an exam (spec 7): may the student go on with this answer? One box must be ticked, of several at least one */
export function isComplete({ type, boxes, required }: Omit<IntroContent, 'text'>, answer: IntroAnswer): boolean {
  if (!required) return true
  return type === 'OPEN' ? !isBlank(answer.text) : answer.boxes.some((place) => place in boxes)
}
