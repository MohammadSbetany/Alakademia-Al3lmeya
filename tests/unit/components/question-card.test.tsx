// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { examLabel, QuestionCard } from '@/components/question-bank/QuestionCard'
import type { ExamUse } from '@/lib/question-bank'

afterEach(cleanup)

const use: ExamUse = { examId: 'e1', type: 'MIDTERM', name: null, classes: ['صف أ', 'صف ب'], semester: 'FIRST', year: '2026-2027', version: 1 }

it('names an exam with its classes, and keeps the two years together and in their order', () => {
  expect(examLabel(use)).toBe('امتحان نصفي، صف أ، صف ب، الفصل الأول \u20662026-\u20602027\u2069')
})

it('links to the exams where the question is, for those who may open them', () => {
  const question = { text: 'Q', options: ['a', 'b', 'c', 'd'], optionKeys: [0, 1, 2, 3], correctKey: 1, hidden: false }
  const { rerender } = render(<QuestionCard question={question} uses={[use]} />)
  expect(screen.queryByRole('link')).toBeNull()
  rerender(<QuestionCard question={question} uses={[use]} examHref={(id) => `/exams/${id}`} />)
  expect(screen.getByRole('link').getAttribute('href')).toBe('/exams/e1')
})
