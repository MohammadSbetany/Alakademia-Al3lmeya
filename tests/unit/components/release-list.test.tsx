// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { ReleaseList } from '@/components/grades/ReleaseList'
import type { ReleaseOffering } from '@/lib/db/queries/grade-pages'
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
