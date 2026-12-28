// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResultItem, ResultView } from '@/components/exam-taking/ResultView'
import { fillText, messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ useRouter: () => ({}), unstable_rethrow: () => {} }))
vi.mock('@/app/actions/report-question', () => ({ reportExamQuestionAction: vi.fn(), reportQuestionAction: vi.fn() }))
afterEach(cleanup)

const t = messages.examTaking
const options = [3, 1, 4, 2].map((key) => ({ key, text: `Option ${key}` }))
const item = (id: string, chosenKey: number | null, points = '1.50') => ({ id, text: `Text ${id}`, options, points, correctKey: 1, chosenKey })
const result: ComponentProps<typeof ResultView> = {
  examId: 'e', reported: ['b'], points: '3.5', total: '5.5', questions: [item('a', 1), item('b', 4, '2'), item('c', null, '2')],
}

/** The words of each question: about the answer, and those beside an option */
const words = () => screen.getAllByRole('article').map((article) => ({
  answer: [t.right, t.wrong, t.unanswered].filter((word) => within(article).queryByText(word)),
  options: within(article).getAllByRole('listitem').flatMap((option, index) =>
    [t.yours, t.correctOne].filter((word) => option.textContent!.includes(word)).map((word) => `${index} ${word}`)),
}))

describe('the result of an exam', () => {
  it('shows the points, and says in words what was right, wrong or empty', () => {
    render(<ResultView {...result} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('نقاطك: 3.5 من 5.5')
    expect(words()).toEqual([
      { answer: [t.right], options: [`1 ${t.yours}`, `1 ${t.correctOne}`] },
      { answer: [t.wrong], options: [`1 ${t.correctOne}`, `2 ${t.yours}`] },
      { answer: [t.unanswered], options: [`1 ${t.correctOne}`] },
    ])
    const [first] = screen.getAllByRole('article')
    expect(first.textContent).toContain(fillText(messages.examTakingNew.questionPoints, { points: 1.5 }))
    expect(first.textContent).toContain(fillText(t.question, { number: 1, count: 3 }))
    expect(within(first).getAllByRole('listitem').map((option) => option.textContent!.slice(0, 10))).toEqual([
      'أ)Option 3', 'ب)Option 1', 'ج)Option 4', 'د)Option 2',
    ])
  })

  it('shows only the correct answers without an attempt', () => {
    render(<ResultView examId="e" reported={[]} points={null} total="5.5" questions={[item('a', null)]} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(t.state.MISSED)
    expect(words()).toEqual([{ answer: [], options: [`1 ${t.correctOne}`] }])
    // Only who took the exam reports a question (practice-exams 5.8)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('has a report button with the number of each question, but not for one that was reported (practice-exams 5.8)', () => {
    render(<ResultView {...result} />)
    const report = messages.questionReports
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(
      [1, 3].map((number) => `${report.action.report}: ${fillText(t.question, { number, count: 3 })}`)
    )
    expect(within(screen.getAllByRole('article')[1]).getByText(report.done)).toBeDefined()
  })

  it('can show one question without points, with something below it', () => {
    const { points: _, ...question } = item('a', 1)
    render(<ResultItem question={question} number={2} count={9}><button>Report</button></ResultItem>)
    expect(screen.getByRole('heading').textContent).toBe(fillText(t.question, { number: 2, count: 9 }))
    expect(screen.getByRole('button')).toBeDefined()
  })
})
