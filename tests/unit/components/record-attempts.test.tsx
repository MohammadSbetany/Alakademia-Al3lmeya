// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { RecordAttempts } from '@/components/exams/RecordAttempts'

afterEach(cleanup)

type Attempts = Parameters<typeof RecordAttempts>[0]['attempts']
const attempt = (id: string, academicYearId: string, startedAt: string) => ({
  id, examId: `exam-${id}`, examType: 'MIDTERM', examName: null, subject: `subject-${id}`, academicYearId, studentId: 's', makeup: false,
  withdrawn: false, startedAt: new Date(startedAt), endedAt: new Date(startedAt), endKind: 'SUBMITTED', state: 'SUBMITTED', counts: true,
  released: true, answers: 1, lastSavedAt: null,
}) satisfies Attempts[number]

it('shows the attempts of the latest year, and closes each earlier one with its year and number (12.6)', () => {
  render(<RecordAttempts
    attempts={[attempt('c', 'new', '2026-11-01'), attempt('b', 'old', '2026-02-01'), attempt('a', 'old', '2025-11-01')]}
    years={[{ id: 'new', name: '2026-2027' }, { id: 'old', name: '2025-2026' }]}
  />)
  const closed = document.querySelectorAll('details')
  expect(closed).toHaveLength(1)
  expect(closed[0].open).toBe(false)
  expect(closed[0].querySelector('summary')!.textContent).toMatch(/2025-2026 \(2\)$/)
  const links = [...document.querySelectorAll('a')].map((link) => [link.getAttribute('href'), closed[0].contains(link)])
  expect(links).toEqual([['/admin/exams/exam-c/students/s', false], ['/admin/exams/exam-b/students/s', true], ['/admin/exams/exam-a/students/s', true]])
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
})
