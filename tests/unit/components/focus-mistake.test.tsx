// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AcademicYearForm } from '@/components/academics/AcademicYearForm'
import { ClassForm } from '@/components/academics/ClassForm'
import { SubjectList } from '@/components/academics/SubjectList'
import { messages } from '@/lib/i18n'

const refused = vi.hoisted(() => vi.fn())
vi.mock('@/app/actions/academic-years', () => ({
  createAcademicYearAction: refused, updateAcademicYearAction: refused, deleteAcademicYearAction: refused,
}))
vi.mock('@/app/actions/classes', () => ({
  createClassAction: refused, updateClassAction: refused, deleteClassAction: refused, offeringChoicesAction: vi.fn(),
}))
vi.mock('@/app/actions/subjects', () => ({ createSubjectAction: refused, updateSubjectAction: refused, deleteSubjectAction: refused }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(cleanup)

const texts = messages.academics
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const field = (label: string) => screen.getByLabelText(new RegExp(label))

it('goes to the first empty field of a class, and stays where admin writes', () => {
  render(<ClassForm years={[]} initial={{ name: '', academicYearId: '', studyYear: '' }} pick={{ subjects: [], offerings: [] }} />)
  press(texts.pages.createClass)
  expect(document.activeElement).toBe(field(texts.pages.className))
  expect(screen.getByText(texts.classNameRequired)).toBeDefined()
  field(texts.pages.studyYear).focus()
  fireEvent.change(field(texts.pages.className), { target: { value: 'أ' } })
  expect(document.activeElement).toBe(field(texts.pages.studyYear))
  press(texts.pages.createClass)
  expect(document.activeElement).toBe(field(texts.pages.year))
  expect(refused).not.toHaveBeenCalled()
})

it('goes to the first wrong date of a year, also after the second try', () => {
  render(<AcademicYearForm initial={{}} />)
  const [first] = screen.getAllByLabelText(new RegExp(texts.new.startDate))
  for (const _ of [1, 2]) {
    press(texts.pages.createYear)
    expect(document.activeElement).toBe(first)
    first.blur()
  }
})

it('goes to the field that the server refused', async () => {
  refused.mockResolvedValue({ success: false, error: 'academics.subjectNameRequired', field: 'name' })
  render(<SubjectList subjects={[]} />)
  press(texts.new.addSubject)
  await waitFor(() => expect(document.activeElement).toBe(field(texts.pages.subjectName)))
  expect(screen.getByText(texts.subjectNameRequired)).toBeDefined()
})
