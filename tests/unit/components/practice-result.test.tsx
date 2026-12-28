// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PracticeResult } from '@/components/practice/PracticeResult'
import { messages } from '@/lib/i18n'

vi.mock('@/app/actions/report-question', () => ({ reportExamQuestionAction: vi.fn(), reportQuestionAction: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }))
afterEach(cleanup)

const t = messages.examTaking
const options = [1, 2, 3, 4].map((key) => ({ key, text: `خيار ${key}` }))
const question = (place: number, chosen: number | null, edited = false) =>
  ({ place, text: `سؤال ${place}`, options, chosen, correct: 2, edited, reported: false })

it('says "right", "wrong" and "no answer" as words, beside the options they belong to', () => {
  render(<PracticeResult practiceExamId="p" questions={[question(1, 2), question(2, 3, true), question(3, null)]} />)
  const [right, wrong, none] = screen.getAllByRole('article').map((article) => within(article))
  expect(right.getByText(t.right)).toBeTruthy()
  expect(wrong.getByText(t.wrong)).toBeTruthy()
  expect(none.getByText(t.unanswered)).toBeTruthy()

  const option = (card: typeof wrong, key: number) => card.getByText(`خيار ${key}`).closest('li')!.textContent
  expect(option(wrong, 3)).toContain(t.yours)
  expect(option(wrong, 3)).not.toContain(t.correctOne)
  expect(option(wrong, 2)).toContain(t.correctOne)
  expect(none.queryByText(t.yours)).toBeNull()

  expect(wrong.getByText(messages.practice.edited)).toBeTruthy()
  expect(right.queryByText(messages.practice.edited)).toBeNull()
})
