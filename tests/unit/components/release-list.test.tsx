// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { ReleaseList } from '@/components/grades/ReleaseList'
import type { ReleaseOffering } from '@/lib/db/queries/grade-pages'
import type { YearOutcome } from '@/lib/db/queries/year-outcome'
import { fillText, messages } from '@/lib/i18n'

const release = vi.hoisted(() => vi.fn())
vi.mock('@/app/actions/grade-release', () => ({ releaseGradesAction: release, fillWithZeroAction: vi.fn() }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const texts = messages.grades
const offering = (n: number, students = 1): ReleaseOffering => ({
  id: `o${n}`, subject: `مادة-${n}.`, semester: 'FIRST', year: '2026-2027', total: '100', isFull: true, classes: [], notReady: [], released: 0,
  ready: Array.from({ length: students }, (_, i) => ({ enrollmentId: `${n}-${i}`, name: `طالب ${i}`, className: 'صف' })),
})
const box = (n: number) => screen.getByRole<HTMLInputElement>('checkbox', { name: new RegExp(`مادة-${n}\\.`) })

it('says why no other offering can be chosen after 60, and lets admin choose another one instead', () => {
  render(<ReleaseList offerings={Array.from({ length: 62 }, (_, i) => offering(i))} />)
  const limit = fillText(texts.maxOfferings, { count: 60 })
  // Found only once, because the search by role is slow
  const boxes = screen.getAllByRole<HTMLInputElement>('checkbox').filter((one) => one.closest('label')?.textContent?.includes('مادة-'))
  expect(boxes).toHaveLength(62)
  for (const one of boxes.slice(0, 59)) fireEvent.click(one)
  expect(screen.queryByText(limit)).toBeNull()
  fireEvent.click(boxes[59])
  // Beside the button, and in each of the two that cannot be chosen now
  expect(screen.getAllByText(limit)).toHaveLength(3)
  expect([boxes[60].disabled, boxes[0].disabled]).toEqual([true, false])
  fireEvent.click(boxes[0])
  expect(screen.queryByText(limit)).toBeNull()
  expect(boxes[60].disabled).toBe(false)
})

it('says that there are more students than one release takes, and asks nothing', () => {
  render(<ReleaseList offerings={[offering(1, 600), offering(2, 401)]} />)
  fireEvent.click(box(1))
  const limit = fillText(texts.maxStudents, { count: 1000 })
  expect(screen.queryByText(limit)).toBeNull()
  fireEvent.click(box(2))
  screen.getByText(limit)
  fireEvent.click(screen.getByRole('button', { name: texts.release }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(release).not.toHaveBeenCalled()
})

it('shows the summary of the year with links to the lists, until admin chooses again (10.13)', async () => {
  const year: YearOutcome = {
    moved: [{ class: { id: 'c3', name: 'الثالثة صباحي', studyYear: 3, year: { id: 'y', name: '2027-2028' } }, count: 5 }],
    finished: 0, staying: 0, waiting: { count: 2, reasons: [{ reason: 'recitation', count: 2 }, { reason: 'nextClass', count: 1 }] },
    undecided: { failed: 3, automaticFailed: 0 }, withInactive: false,
  }
  release.mockResolvedValue({ success: true, data: { released: 10, year } })
  const { rerender } = render(<ReleaseList offerings={[offering(1)]} />)
  fireEvent.click(box(1))
  fireEvent.click(screen.getByRole('button', { name: texts.release }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: texts.release }))
  await screen.findByText(texts.yearSummary)
  for (const [text, count] of [[texts.movedUp, 5], [texts.waitForClass, 2], [texts.waitForDecision, 3]] as const) {
    screen.getByText(fillText(text, { count }))
  }
  screen.getByText(`${messages.academics.waiting.recitation}: 2`)
  screen.getByText(`${messages.academics.waiting.nextClass}: 1`)
  screen.getByText(`${texts.failedSome}: 3`)
  screen.getByText(texts.decideHint)
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/admin/classes/c3', '/admin/waiting', '/admin/grades/decisions'])
  // No line for 0
  for (const text of [texts.finishedLastYear, texts.stayInYear, `${texts.automaticFailed}: {count}`]) expect(screen.queryByText(fillText(text, { count: 0 }))).toBeNull()

  // Nothing is left to release, and nobody searched
  rerender(<ReleaseList offerings={[]} />)
  screen.getByText(texts.yearSummary)
  expect(screen.queryByText(messages.readyResults.noneFound)).toBeNull()

  rerender(<ReleaseList offerings={[offering(2)]} />)
  fireEvent.click(box(2))
  expect(screen.queryByText(texts.yearSummary)).toBeNull()
})
