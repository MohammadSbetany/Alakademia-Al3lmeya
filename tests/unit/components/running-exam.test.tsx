// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RunningExam } from '@/components/exam-taking/RunningExam'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => {
  const router = { refresh }
  return { useRouter: () => router }
})
beforeEach(() => refresh.mockClear())
afterEach(cleanup)

const show = (now: string) => render(
  <>
    {['a', 'b'].map((id) => <RunningExam key={id} title={id} href={`/exams/${id}/attempt`} left={600} now={now} />)}
  </>
)

// Each new answer has a new time, so a refresh here would never stop
it('two running exams on a new page do not load it again', () => {
  show('2026-12-27T10:00:00.000Z')
  expect(screen.getAllByRole('timer')).toHaveLength(2)
  expect(refresh).not.toHaveBeenCalled()
})

it('the back button brings the page as it was, and it loads again', () => {
  show('2026-12-27T11:00:00.000Z').unmount()
  expect(refresh).not.toHaveBeenCalled()
  show('2026-12-27T11:00:00.000Z')
  expect(refresh).toHaveBeenCalled()
})
