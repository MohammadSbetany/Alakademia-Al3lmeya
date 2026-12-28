// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AddSubjectForm } from '@/components/academics/AddSubjectForm'
import { ClassForm } from '@/components/academics/ClassForm'
import type { OfferingChoiceData } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'

const actions = vi.hoisted(() => ({ create: vi.fn(), add: vi.fn(), offerings: vi.fn() }))
vi.mock('@/app/actions/classes', () => ({
  createClassAction: actions.create, updateClassAction: vi.fn(), addClassSubjectAction: actions.add, offeringChoicesAction: actions.offerings,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => {
  vi.resetAllMocks()
  actions.create.mockResolvedValue({ success: true, data: null })
  actions.add.mockResolvedValue({ success: true, data: { refused: [] } })
})
afterEach(cleanup)

const texts = messages.academics
const offering = (id: string, academicYearId: string, semester: 'FIRST' | 'SECOND' = 'FIRST'): OfferingChoiceData =>
  ({ id, subjectId: 'fiqh', academicYearId, semester, classes: [], teachers: [] })
const subjects = [{ id: 'fiqh', name: 'فقه', stopped: false }, { id: 'nahw', name: 'نحو', stopped: false }]

const field = (label: string) => screen.getByRole('combobox', { name: new RegExp(`^${label}`) })
const pick = (label: string, value: string) => act(async () => void fireEvent.change(field(label), { target: { value } }))
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
const radios = () => screen.getAllByRole<HTMLInputElement>('radio')
const isNew = (radio: HTMLInputElement) => radio.closest('label')!.textContent === texts.new.newOffering
const note = () => screen.queryByText(texts.new.sharedOfferingNote)

/** A new offering is the first one, and only it is chosen */
function expectNew(count: number) {
  expect(radios()).toHaveLength(count)
  expect(isNew(radios()[0])).toBe(true)
  expect(radios().map((radio) => radio.checked)).toEqual(radios().map((_radio, i) => i === 0))
}

it('a subject for a class starts as a new offering, whatever admin changes before (5.6)', async () => {
  render(
    <AddSubjectForm
      classId="c" subjects={subjects} taken={[]} students={[]} initial={{ semester: 'FIRST', subjectId: 'fiqh' }}
      offerings={[offering('one', 'y'), offering('two', 'y', 'SECOND')]}
    />
  )
  expectNew(2)
  fireEvent.click(radios()[1])
  expect(radios()[1].checked).toBe(true)

  await pick(texts.pages.semester, 'SECOND')
  expectNew(2)
  await press(texts.new.addSubject)
  expect(actions.add).toHaveBeenCalledWith(expect.objectContaining({ semester: 'SECOND', subjectId: 'fiqh', offeringId: null }))
})

it('a new class shares nothing by itself, also after another academic year (5.6)', async () => {
  actions.offerings.mockResolvedValue({ success: true, data: [offering('later', 'y2')] })
  render(
    <ClassForm
      years={[{ id: 'y1', name: '2026-2027' }, { id: 'y2', name: '2027-2028' }]}
      initial={{ name: 'صف', academicYearId: 'y1', studyYear: '1' }} pick={{ subjects, offerings: [offering('now', 'y1')] }}
    />
  )
  await press(fillText(texts.pages.addToSemester, { semester: texts.semester.FIRST }))
  await pick(texts.pages.subject, 'fiqh')
  expectNew(2)
  fireEvent.click(radios()[1])

  await pick(texts.pages.year, 'y2')
  expectNew(2)
  fireEvent.click(radios()[1])
  await press(texts.pages.createClass)
  expect(actions.create).toHaveBeenCalledWith(
    expect.objectContaining({ subjects: [{ semester: 'FIRST', subjectId: 'fiqh', offeringId: 'later' }] })
  )
})

it('the note stands there only when an offering could be shared, and belongs to the choice (5.7)', async () => {
  render(
    <AddSubjectForm
      classId="c" subjects={subjects} taken={[]} students={[]} initial={{ semester: 'FIRST', subjectId: 'fiqh' }}
      offerings={[offering('one', 'y')]}
    />
  )
  expect(screen.getByRole('group', { name: texts.pages.offering }).getAttribute('aria-describedby')).toBe(note()!.id)
  await pick(texts.pages.subject, 'nahw')
  expect(note()).toBeNull()
  expectNew(1)
})
