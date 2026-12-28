// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExamList } from '@/components/exams/ExamList'
import type { ExamRow, getExamList } from '@/lib/exams'
import { formatDate, formatTime, messages } from '@/lib/i18n'

// Only a path is needed from there, and the rest reads the database
vi.mock('@/lib/exams', () => ({ examsPath: (area: string) => `/${area}/exams` }))

afterEach(cleanup)

const texts = messages.examsNew
const DATES = { startsAt: new Date('2026-11-10T07:00:00Z'), endsAt: new Date('2026-11-10T09:30:00Z') }
const exam = (id: string, more: Partial<ExamRow> = {}): ExamRow => ({
  id, type: 'MIDTERM', name: null, offeringId: 'o', subjectId: 's', subject: 'الفقه', classes: ['صف أ', 'صف ب'], semester: 'FIRST',
  year: '2026-2027', state: 'PUBLISHED', ...DATES, durationMinutes: 60, outside: false, questionCount: 20, missing: [], ...more,
})
const EXAMS = [
  exam('planned'),
  exam('draft', { type: 'ADDITIONAL', name: 'بحث', state: 'DRAFT', startsAt: null, endsAt: null, durationMinutes: null, questionCount: 0, missing: ['dates', 'duration'] }),
  exam('late', { type: 'FINAL', outside: true }),
]
function show(area: 'admin' | 'teacher', rows: ExamRow[]) {
  const data = { view: { page: 1 }, choices: { years: [], classes: [], subjects: [] }, rows, total: rows.length, page: 1, pages: 1 }
  render(<ExamList area={area} data={data as Awaited<ReturnType<typeof getExamList>>} />)
}
const rows = () => within(screen.getByRole('table', { name: messages.exams.title })).getAllByRole('row').slice(1)
const when = (at: Date) => `${formatDate(at)} ${formatTime(at)}`
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent)

describe('the table of the exams (13.9)', () => {
  it('has a head for every column', () => {
    show('admin', EXAMS)
    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
      messages.academics.pages.subject, messages.lectures.new.classLabel, texts.typeLabel, texts.start, texts.end,
      messages.accounts.status, texts.missingHead,
    ])
  })

  it('shows the dates, the state and what is missing, and an empty cell without a date', () => {
    show('admin', EXAMS)
    const [planned, draft] = rows()
    expect(cells(planned)).toEqual([
      `الفقه${messages.academics.semester.FIRST} 2026-2027`, 'صف أ، صف ب', when(DATES.startsAt), when(DATES.endsAt),
      messages.exams.state.PUBLISHED, '',
    ])
    expect(cells(draft).slice(2)).toEqual(['', '', messages.exams.state.DRAFT, `${texts.missing.dates}، ${texts.missing.duration}`])
  })

  it.each(['admin', 'teacher'] as const)('links the type to the page of the exam in the area of the %s', (area) => {
    show(area, EXAMS)
    const links = rows().map((row) => within(within(row).getByRole('rowheader')).getByRole('link'))
    expect(links.map((link) => link.getAttribute('href'))).toEqual(EXAMS.map(({ id }) => `/${area}/exams/${id}`))
    // Two midterms have the same words. The name for a screen reader starts with them, and is another one for each
    expect(links[0].textContent).toBe(messages.exams.type.MIDTERM)
    expect(links[0].getAttribute('aria-label')).toBe(`${messages.exams.type.MIDTERM}، الفقه، صف أ، صف ب، ${messages.academics.semester.FIRST}، 2026-2027`)
    expect(links[1].textContent).toBe(`${messages.exams.type.ADDITIONAL}: بحث`)
  })

  it('tells only admin that the dates are outside the semester', () => {
    show('admin', EXAMS)
    expect(rows()[2].textContent).toContain(texts.outsideSemester)
    cleanup()
    show('teacher', EXAMS)
    expect(rows()[2].textContent).not.toContain(texts.outsideSemester)
  })

  it('keeps the cards for a phone, and has no table without an exam', () => {
    show('teacher', EXAMS)
    expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(3)
    cleanup()
    show('teacher', [])
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText(messages.exams.empty)).toBeTruthy()
  })
})
