// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RunningExam } from '@/components/exam-taking/RunningExam'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => {
  const router = { refresh }
  return { useRouter: () => router }
})
// The site answers the question before a refresh (useSafeRefresh)
const probe = vi.fn()
beforeEach(() => {
  refresh.mockClear()
  probe.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', probe)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = (now: string) => render(
  <>
    {['a', 'b'].map((id) => <RunningExam key={id} title={id} href={`/exams/${id}/attempt`} left={600} now={now} />)}
  </>
)

// Each new answer has a new time, so a refresh here would never stop
it('two running exams on a new page do not load it again', async () => {
  show('2026-12-27T10:00:00.000Z')
  expect(screen.getAllByRole('timer')).toHaveLength(2)
  // Not even the question before a refresh, which would come at once
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(probe).not.toHaveBeenCalled()
  expect(refresh).not.toHaveBeenCalled()
})

it('the back button brings the page as it was, and it loads again', async () => {
  show('2026-12-27T11:00:00.000Z').unmount()
  expect(refresh).not.toHaveBeenCalled()
  show('2026-12-27T11:00:00.000Z')
  await waitFor(() => expect(refresh).toHaveBeenCalled())
})
