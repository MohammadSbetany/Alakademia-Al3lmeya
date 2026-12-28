// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ClassForm } from '@/components/academics/ClassForm'
import { SubjectList } from '@/components/academics/SubjectList'
import { Announcer } from '@/components/ui/Announcer'
import { messages } from '@/lib/i18n'

const actions = vi.hoisted(() => ({ update: vi.fn(), remove: vi.fn(), choices: vi.fn() }))
vi.mock('@/app/actions/subjects', () => ({
  createSubjectAction: vi.fn(), updateSubjectAction: actions.update, deleteSubjectAction: actions.remove,
}))
vi.mock('@/app/actions/classes', () => ({
  createClassAction: vi.fn(), updateClassAction: vi.fn(), deleteClassAction: vi.fn(), offeringChoicesAction: actions.choices,
}))
vi.mock('@/app/actions/academic-years', () => ({ deleteAcademicYearAction: vi.fn() }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => {
  vi.resetAllMocks()
  // jsdom has no dialogs
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

const texts = messages.academics

it('sends the name that the page showed when the field was opened (20.13)', async () => {
  actions.update.mockResolvedValue({ success: false, error: 'academics.staleData' })
  const list = (name: string) => <SubjectList subjects={[{ id: 's', name, stopped: false, empty: false }]} />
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
  render(<><Announcer /><SubjectList subjects={[{ id: 's', name: 'فقه', stopped: false, empty: false }]} /></>)
  fireEvent.click(screen.getByRole('button', { name: `${texts.action.stopSubject}: فقه` }))
  await waitFor(() => expect(document.querySelector('[data-announcer]')!.textContent).toBe(texts.new.saved))
})

it('deletes only an empty subject, after a dialog that names it (22.4, 22.5)', async () => {
  const subjects = [{ id: 'a', name: 'فقه', stopped: false, empty: false }, { id: 'b', name: 'فقة', stopped: true, empty: true }]
  render(<SubjectList subjects={subjects} />)
  const { action, title, text } = texts.delete.subject
  const buttons = screen.getAllByRole('button', { name: new RegExp(action) })
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([`${action}: فقة`])

  fireEvent.click(buttons[0])
  const dialog = screen.getByRole('dialog', { name: title.replace('{name}', 'فقة') })
  expect(dialog.textContent).toContain(text)
  fireEvent.click(screen.getByRole('button', { name: messages.ui.cancel }))
  expect(actions.remove).not.toHaveBeenCalled()

  // Another admin used it in the meantime. The dialog stays and says it
  fireEvent.click(buttons[0])
  actions.remove.mockResolvedValue({ success: false, error: 'academics.staleData' })
  fireEvent.click(screen.getByRole('button', { name: action }))
  await screen.findByText(texts.staleData)
  expect(actions.remove).toHaveBeenCalledExactlyOnceWith({ id: 'b', shown: { name: 'فقة', stopped: true } })
  expect(screen.getByRole('dialog')).toBeTruthy()
})

it('keeps the focus near a subject that was deleted, also when the page changes together with the dialog', async () => {
  const left = { id: 'a', name: 'فقه', stopped: false, empty: false }
  const view = render(<SubjectList subjects={[left, { ...left, id: 'b', name: 'خطأ', empty: true }]} />)
  const open = screen.getByRole('button', { name: `${texts.delete.subject.action}: خطأ` })
  open.focus()
  fireEvent.click(open)
  view.rerender(<SubjectList subjects={[left]} />)
  await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('ul')))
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
