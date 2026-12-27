// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelBookUpload, previewBookChange, publishBook } from '@/app/actions/books'
import { PublishDialog, type PublishKind } from '@/components/books/PublishDialog'
import type { ShownEdition } from '@/lib/book-admin'
import { fillText, messages } from '@/lib/i18n'

vi.mock('@/app/actions/books', () => ({ cancelBookUpload: vi.fn(), previewBookChange: vi.fn(), publishBook: vi.fn() }))
const refresh = vi.fn()
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ refresh }) }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})

const texts = messages.books
const done = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(previewBookChange).mockResolvedValue({
    success: true,
    data: [{ id: 'c1', name: 'صف أ', studyYear: 2, yearStart: '2031-09-01', yearEnd: '2032-06-30' }],
  })
  vi.mocked(publishBook).mockResolvedValue({ success: true, data: { fileId: 'u1' } })
})
afterEach(cleanup)

const edition = (id: string, startYear: string | null): ShownEdition =>
  ({ id, title: null, startYearId: startYear && `year-${startYear}`, startYear, hidden: false, currentFileId: 'f', files: [] })
const file = { id: 'u1', name: 'scan.pdf', pageCount: 12, megabytes: 3, uploadedOn: '1.1.2027', uploadedBy: 'مدير' }

function show(editions: ShownEdition[], intent?: PublishKind) {
  const view = (version: string) => (
    <PublishDialog
      subject={{ id: 's1', name: 'فقه' }} version={version} file={file} editions={editions}
      years={[{ id: 'y1', name: '2031-2032' }]} intent={intent} onDone={done}
    />
  )
  const result = render(view('v1'))
  return { reload: (version: string) => result.rerender(view(version)) }
}
const dialog = () => screen.getByRole('dialog')
const press = (name: string, within_: HTMLElement = document.body) =>
  act(async () => void fireEvent.click(within(within_).getByRole('button', { name })))
const change = (element: HTMLElement, value: string) =>
  act(async () => void fireEvent.change(element, { target: { value } }))

describe('publishing', () => {
  it('shows subject, file name, pages, size and a link to the pages before anything is published', () => {
    show([])
    const card = screen.getByRole('region', { name: texts.admin.waiting })
    for (const text of ['فقه', 'scan.pdf', '12', fillText(texts.size, { size: 3 })]) within(card).getByText(text)
    expect(within(card).getByRole('link').getAttribute('href')).toBe('/admin/books/files/u1')
    expect(publishBook).not.toHaveBeenCalled()
  })

  it('publishes the first book only from the dialog, with the title and the version of the page', async () => {
    show([])
    await change(screen.getByLabelText(texts.bookTitle), 'المختصر')
    await press(texts.publish)
    expect(publishBook).not.toHaveBeenCalled()
    expect(previewBookChange).not.toHaveBeenCalled()
    await press(texts.publish, dialog())
    expect(publishBook).toHaveBeenCalledExactlyOnceWith({
      subjectId: 's1', version: 'v1', uploadId: 'u1', target: { kind: 'first', title: 'المختصر' },
    })
    expect(done).toHaveBeenCalledWith(texts.admin.published)
  })

  it('asks what to do when it does not know it, and does nothing before', async () => {
    show([edition('e1', null)])
    await press(texts.publish)
    expect(screen.getByRole('alert').textContent).toBe(messages.ui.fieldRequired)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the classes of a replacement, of the edition that admin chose', async () => {
    show([edition('e2', '2031-2032'), edition('e1', null)], 'replace')
    await change(screen.getByLabelText(texts.admin.whichEdition), 'e1')
    await press(texts.publish)
    expect(previewBookChange).toHaveBeenCalledWith({ subjectId: 's1', change: { kind: 'replace', editionId: 'e1' } })
    within(dialog()).getByText('صف أ')
    within(dialog()).getByText('2031-2032')
    await press(messages.ui.cancel, dialog())
    expect(publishBook).not.toHaveBeenCalled()
    await press(texts.publish)
    await press(texts.publish, dialog())
    expect(vi.mocked(publishBook).mock.calls[0][0]).toMatchObject({ target: { kind: 'replace', editionId: 'e1' } })
  })

  it('needs a year for a new edition, and shows a taken year beside the field', async () => {
    vi.mocked(previewBookChange).mockResolvedValue({ success: false, error: 'books.yearTaken', field: 'startYearId' })
    show([edition('e1', null)], 'edition')
    await press(texts.publish)
    expect(screen.getByRole('alert').textContent).toBe(texts.admin.yearRequired)
    const year = screen.getByLabelText(new RegExp(texts.admin.startYear))
    await change(year, 'y1')
    await press(texts.publish)
    expect(screen.getByRole('alert').textContent).toBe(texts.yearTaken)
    expect(year.getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('reloads after "the data changed", keeps the file, and publishes it with the new version', async () => {
    vi.mocked(publishBook).mockResolvedValueOnce({ success: false, error: 'academics.staleData' })
    const page = show([])
    await press(texts.publish)
    await press(texts.publish, dialog())
    expect(refresh).toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe(messages.academics.staleData)
    page.reload('v2')
    await press(texts.publish)
    await press(texts.publish, dialog())
    expect(vi.mocked(publishBook).mock.calls[1][0]).toMatchObject({ uploadId: 'u1', version: 'v2' })
  })

  it('shows the message of the same file', async () => {
    vi.mocked(publishBook).mockResolvedValue({ success: false, error: 'books.sameFile' })
    show([edition('e1', null)], 'replace')
    await press(texts.publish)
    await press(texts.publish, dialog())
    expect(screen.getByRole('alert').textContent).toBe(texts.sameFile)
  })

  it('removes the uploaded file only after a confirmation', async () => {
    vi.mocked(cancelBookUpload).mockResolvedValue({ success: true, data: null })
    show([])
    await press(texts.admin.discard)
    expect(cancelBookUpload).not.toHaveBeenCalled()
    await press(texts.admin.discard, dialog())
    expect(cancelBookUpload).toHaveBeenCalledExactlyOnceWith({ uploadId: 'u1' })
  })
})
