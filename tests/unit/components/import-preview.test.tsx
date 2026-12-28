// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FilePreview } from '@/components/question-bank/FilePreview'
import { ImportList } from '@/components/question-bank/ImportList'
import { fillText, messages } from '@/lib/i18n'
import type { PreviewItem, PreviewQuestion } from '@/lib/question-import/preview'

const actions = vi.hoisted(() => ({ importQuestions: vi.fn(), hide: vi.fn() }))
vi.mock('@/app/actions/question-import', () => ({
  importQuestionsAction: actions.importQuestions,
  hideImportAction: actions.hide,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), usePathname: () => '/' }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const texts = messages.questionImport
const labels = messages.questionImportNew

const question = (number: number, extra: Partial<PreviewQuestion> = {}): PreviewQuestion => ({
  kind: 'question', number, text: `سؤال ${number}`, difficulty: 'EASY', correct: 1, problems: [], notes: [],
  options: ([0, 1, 2, 3] as const).map((letter) => ({ letter, text: `خيار ${letter}` })),
  ...extra,
})

const props = (items: PreviewItem[], more: Partial<Parameters<typeof FilePreview>[0]> = {}) => ({
  previewId: 'p', subject: { id: 's', name: 'الفقه' }, items, page: 1, pages: 2,
  totals: { valid: 3, errors: 0, duplicates: 0, notes: 0 }, selected: 3, allInBank: false, importedBefore: null,
  filter: undefined, ...more,
})

const box = (number: number) =>
  screen.getByRole('checkbox', { name: `${labels.select}: ${fillText(labels.number, { number })}` }) as HTMLInputElement
const chosen = (count: number) => screen.getByText(fillText(labels.selected, { count }))
const button = (name: string) => screen.getByRole('button', { name })

describe('the preview of a file', () => {
  it('selects what has no error and is not similar, and gives no box to an error (6.6)', () => {
    render(<FilePreview {...props([
      question(1),
      question(2, { notes: ['similar'] }),
      question(3, { notes: ['marked'] }),
      question(4, { problems: [{ code: 'letterTwice', letter: 1 }, { code: 'inFile' }] }),
      { kind: 'other', text: 'عنوان', object: false },
    ])} />)
    expect([box(1).checked, box(2).checked, box(3).checked]).toEqual([true, false, true])
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
    for (const text of [fillText(texts.problem.letterTwice, { letter: 'ب' }), texts.problem.inFile, texts.note.similar, texts.note.marked, texts.otherText]) {
      expect(document.body.textContent).toContain(text)
    }
  })

  it('keeps the selection while the pages change, and sends only the differences (6.6, 6.7)', async () => {
    actions.importQuestions.mockResolvedValue({ success: true, data: { imported: 3, skipped: 0 } })
    const page = render(<FilePreview {...props([question(1), question(2, { notes: ['similar'] })])} />)
    fireEvent.click(box(1))
    fireEvent.click(box(2))
    chosen(3)
    page.rerender(<FilePreview {...props([question(21)], { page: 2 })} />)
    fireEvent.click(box(21))
    chosen(2)
    page.rerender(<FilePreview {...props([question(1), question(2, { notes: ['similar'] })])} />)
    expect([box(1).checked, box(2).checked]).toEqual([false, true])

    fireEvent.click(button(texts.action.confirm))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain(fillText(messages.examsNew.confirm.importQuestions, { subject: 'الفقه', count: 2 }))
    expect(actions.importQuestions).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: texts.action.confirm }))
    await screen.findByText(fillText(texts.imported, { count: 3 }))
    expect(actions.importQuestions).toHaveBeenCalledWith({ previewId: 'p', changed: [1, 2, 21] })
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('counts the questions that entered the bank meanwhile (6.9)', async () => {
    actions.importQuestions.mockResolvedValue({ success: true, data: { imported: 2, skipped: 1 } })
    render(<FilePreview {...props([question(1)])} />)
    fireEvent.click(button(texts.action.confirm))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: texts.action.confirm }))
    await screen.findByText(fillText(texts.skipped, { count: 1 }))
  })

  it('keeps the selection without a connection', async () => {
    actions.importQuestions.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<FilePreview {...props([question(1)])} />)
    fireEvent.click(box(1))
    fireEvent.click(button(texts.action.confirm))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: texts.action.confirm }))
    await screen.findByText(messages.questionBank.connectionLost)
    expect(box(1).checked).toBe(false)
  })

  it('has the totals, the filters as links, and the texts of 6.8 and 6.10', () => {
    const totals = { valid: 4, errors: 1, duplicates: 2, notes: 3 }
    render(<FilePreview {...props([question(1)], { totals, importedBefore: '1 أيلول 2026', filter: 'errors' })} />)
    for (const text of [fillText(texts.totals, totals), fillText(texts.sameFile, { date: '1 أيلول 2026' }), texts.fixInWord]) {
      expect(screen.getByText(text)).toBeDefined()
    }
    const links = within(screen.getByRole('navigation', { name: labels.filterLabel })).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      ['', '?filter=valid', '?filter=errors', '?filter=duplicates', '?filter=notes'].map((q) => `/admin/question-bank/s/import/p${q}`)
    )
    expect(screen.getByRole('link', { name: labels.filter.errors }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('link', { name: `${messages.pagination.page} 2` }).getAttribute('href')).toBe(
      '/admin/question-bank/s/import/p?filter=errors&page=2'
    )
  })

  it('has no import button when all questions are in the bank (6.10)', () => {
    render(<FilePreview {...props([question(1, { problems: [{ code: 'inBank' }] })], { allInBank: true, selected: 0 })} />)
    expect(screen.getByText(texts.allInBank)).toBeDefined()
    expect(screen.queryByRole('button', { name: texts.action.confirm })).toBeNull()
  })

  it('shows verses and tashkeel exactly, with the Quran font where the site uses it', () => {
    // Al-Ikhlas 112:1, between the brackets of a verse
    const verse = '﴿قُلْ هُوَ ٱللَّهُ أَحَدٌ﴾'
    render(<FilePreview {...props([question(1, { text: verse })])} />)
    const shown = screen.getByText(verse)
    expect(shown.textContent).toBe(verse)
    expect(shown.closest('.font-quran')).not.toBeNull()
  })
})

describe('the list of imports', () => {
  const row = { id: 'i', fileName: 'أسئلة.docx', date: '1 أيلول 2026', admin: 'المدير', count: 5, visible: 4 }

  it('asks before it hides the questions of an import (6.13)', async () => {
    actions.hide.mockResolvedValue({ success: true, data: { hidden: 4 } })
    render(<ImportList subjectId="s" imports={[row, { ...row, id: 'j', fileName: 'قديم.docx', visible: 0 }]} />)
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(button(`${texts.action.hide}: ${row.fileName}`))
    expect(screen.getByRole('dialog').textContent).toContain(messages.examsNew.confirm.hideImport)
    expect(actions.hide).not.toHaveBeenCalled()
    fireEvent.click(button(texts.action.hide))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(actions.hide).toHaveBeenCalledWith({ importId: 'i' })
  })

  it('says when nothing was imported', () => {
    render(<ImportList subjectId="s" imports={[]} />)
    expect(screen.getByText(labels.empty)).toBeDefined()
  })
})
