// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddStudentsForm } from '@/components/academics/AddStudentsForm'
import { MAX_STUDENTS, StudentPicker } from '@/components/academics/StudentPicker'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/class-students', () => ({ addStudentsAction: vi.fn(), searchStudentsAction: vi.fn() }))

afterEach(cleanup)

const student = (id: string, name: string, more = {}) => ({ id, name, active: true, inClass: false, ...more })
const texts = messages.academics
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const form = (students: ReturnType<typeof student>[]) => (
  <AddStudentsForm
    classId="c"
    search=""
    students={students}
    page={1}
    pages={1}
    today="2026-12-01"
    subjects={[
      { offeringId: 'o1', subject: 'فقه', semester: 'FIRST', ended: true },
      { offeringId: 'o2', subject: 'نحو', semester: 'SECOND', ended: false },
    ]}
  />
)

describe('the student picker', () => {
  it('keeps the choice when other students are shown, and lets admin take one out', () => {
    const { rerender } = render(form([student('a', 'أحمد', { idLast4: '1234' })]))
    fireEvent.click(box(/أحمد/))
    rerender(form([student('b', 'بلال')]))
    fireEvent.click(box(/بلال/))
    expect(screen.getByText(texts.new.selected.replace('{count}', '2'))).toBeTruthy()
    const out = screen.getByRole('button', { name: `${texts.new.takeOut}: أحمد ****1234` })
    expect(out.textContent).toContain('****1234')
    fireEvent.click(out)
    expect(screen.getByText(texts.new.selected.replace('{count}', '1'))).toBeTruthy()
  })

  it('chooses the subjects whose semester has not ended', () => {
    render(form([]))
    expect(box(/فقه/).checked).toBe(false)
    expect(box(/نحو/).checked).toBe(true)
  })

  it('cannot choose a student of the class, or more than the limit', () => {
    const selected = Array.from({ length: MAX_STUDENTS }, (_, i) => ({ id: `s${i}`, name: `طالب ${i}` }))
    render(
      <StudentPicker
        classId="c"
        search=""
        page={1}
        pages={1}
        students={[student('s0', 'مختار'), student('new', 'جديد'), student('old', 'قديم', { inClass: true })]}
        selected={selected}
        onToggle={() => {}}
      />
    )
    expect(box(/مختار/).disabled).toBe(false)
    expect(box(/جديد/).disabled).toBe(true)
    expect(box(/قديم/).disabled).toBe(true)
    expect(screen.getByText(texts.pages.limit)).toBeTruthy()
  })
})
