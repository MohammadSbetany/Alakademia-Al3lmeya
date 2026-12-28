// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ClassForm } from '@/components/academics/ClassForm'
import { SubjectList } from '@/components/academics/SubjectList'
import { Announcer } from '@/components/ui/Announcer'
import { messages } from '@/lib/i18n'

const actions = vi.hoisted(() => ({ update: vi.fn(), choices: vi.fn() }))
vi.mock('@/app/actions/subjects', () => ({ createSubjectAction: vi.fn(), updateSubjectAction: actions.update }))
vi.mock('@/app/actions/classes', () => ({
  createClassAction: vi.fn(), updateClassAction: vi.fn(), offeringChoicesAction: actions.choices,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const texts = messages.academics

it('sends the name that the page showed when the field was opened (20.13)', async () => {
  actions.update.mockResolvedValue({ success: false, error: 'academics.staleData' })
  const list = (name: string) => <SubjectList subjects={[{ id: 's', name, stopped: false }]} />
  const view = render(list('فقه'))
  fireEvent.click(screen.getByRole('button', { name: `${texts.pages.rename}: فقه` }))
  // The page gets the change of another admin while the field is open
  view.rerender(list('أصول الفقه'))
  const field = screen.getAllByRole('textbox').at(-1)!
  fireEvent.change(field, { target: { value: 'الفقه' } })
  fireEvent.click(screen.getByRole('button', { name: messages.ui.save }))
  await screen.findByText(texts.staleData)
  expect(actions.update).toHaveBeenCalledWith({ id: 's', name: 'الفقه', shown: { name: 'فقه', stopped: false } })
})

it('says that a subject was stopped, because only the page around the button changes', async () => {
  actions.update.mockResolvedValue({ success: true, data: null })
  render(<><Announcer /><SubjectList subjects={[{ id: 's', name: 'فقه', stopped: false }]} /></>)
  fireEvent.click(screen.getByRole('button', { name: `${texts.action.stopSubject}: فقه` }))
  await waitFor(() => expect(document.querySelector('[data-announcer]')!.textContent).toBe(texts.new.saved))
})

it.each([
  ['a refusal', () => Promise.resolve({ success: false, error: 'academics.staleData' }), texts.staleData],
  ['no answer', () => Promise.reject(new Error('offline')), messages.auth.busy],
])('says that the offerings of another year could not be loaded after %s', async (_, answer, text) => {
  actions.choices.mockImplementation(answer)
  const years = [{ id: 'a', name: '2026-2027' }, { id: 'b', name: '2027-2028' }]
  render(<ClassForm years={years} initial={{ name: '', academicYearId: 'a', studyYear: '' }} pick={{ subjects: [], offerings: [] }} />)
  fireEvent.change(screen.getByLabelText(new RegExp(texts.pages.year)), { target: { value: 'b' } })
  await waitFor(() => expect(screen.getByText(text)).toBeTruthy())
})
