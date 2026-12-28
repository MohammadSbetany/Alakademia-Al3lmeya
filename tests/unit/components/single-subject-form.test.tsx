// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enrollInSubjectAction } from '@/app/actions/student-record'
import { SingleSubjectForm } from '@/components/academics/SingleSubjectForm'
import type { SubjectChoice } from '@/lib/academics'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/student-record', () => ({ enrollInSubjectAction: vi.fn(), replaceSubjectAction: vi.fn() }))

afterEach(cleanup)

const texts = messages.academics
const CHOICE: SubjectChoice = {
  offeringId: 'o1', classId: 'c1', subject: 'فقه', semester: 'FIRST', year: '2026-2027', className: 'أ',
  studyYear: 1, rule: 1, earlier: [],
}

describe('the form for one subject', () => {
  it('adds, or replaces the subject of the address', () => {
    render(<SingleSubjectForm studentId="s1" choices={[CHOICE]} />)
    expect(screen.getByRole('button', { name: texts.new.addSubject })).toBeTruthy()
    cleanup()
    render(<SingleSubjectForm studentId="s1" choices={[CHOICE]} replaced={{ id: 'e1', subject: 'نحو' }} />)
    expect(screen.getByRole('button', { name: texts.new.replaceSubject })).toBeTruthy()
  })

  it('gives the focus to the message that takes the place of the form', async () => {
    vi.mocked(enrollInSubjectAction).mockResolvedValue({ success: true, data: { id: 'e1' } } as never)
    render(<SingleSubjectForm studentId="s1" choices={[CHOICE]} />)
    fireEvent.click(screen.getAllByRole('radio')[0])
    fireEvent.click(screen.getByRole('button', { name: texts.new.addSubject }))
    const message = await screen.findByText(texts.new.saved)
    expect(document.activeElement).toBe(message)
  })

  it('never adds a subject when the one to replace has ended', () => {
    render(<SingleSubjectForm studentId="s1" choices={[CHOICE]} replacedGone />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(texts.staleData)).toBeTruthy()
  })
})
