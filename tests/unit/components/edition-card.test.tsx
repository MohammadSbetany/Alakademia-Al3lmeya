// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { previewBookChange, restoreBookFile, setBookEditionHidden, updateBookEdition } from '@/app/actions/books'
import { EditionCard } from '@/components/books/EditionCard'
import type { ShownEdition } from '@/lib/book-admin'
import { fillText, messages } from '@/lib/i18n'

vi.mock('@/app/actions/books', () => ({
  previewBookChange: vi.fn(), restoreBookFile: vi.fn(), setBookEditionHidden: vi.fn(), updateBookEdition: vi.fn(),
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }))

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
  for (const action of [restoreBookFile, setBookEditionHidden, updateBookEdition]) {
    vi.mocked(action).mockResolvedValue({ success: true, data: null })
  }
  vi.mocked(previewBookChange).mockResolvedValue({ success: true, data: [] })
})
afterEach(cleanup)

const file = (id: string) =>
  ({ id, name: `${id}.pdf`, pageCount: 3, megabytes: 2, uploadedOn: '1.1.2027', uploadedBy: 'مدير' })
const edition: ShownEdition = {
  id: 'e1', title: null, startYearId: 'y1', startYear: '2031-2032', hidden: false, currentFileId: 'new',
  files: [file('new'), file('old')],
}
const show = (change: Partial<ShownEdition> = {}) =>
  render(
    <EditionCard
      subject={{ id: 's1', name: 'فقه' }} version="v1" edition={{ ...edition, ...change }}
      years={[{ id: 'y2', name: '2032-2033' }, { id: 'y1', name: '2031-2032' }]} onDone={done}
    />
  )
const press = (name: string | RegExp, inside: HTMLElement = document.body) =>
  act(async () => void fireEvent.click(within(inside).getByRole('button', { name })))
const confirm = (action: string) => press(action, screen.getByRole('dialog'))
const change = (label: string, value: string) =>
  act(async () => void fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } }))
const base = { subjectId: 's1', version: 'v1' }

describe('an edition', () => {
  it('has a view and a download link for each file, and no way to delete', () => {
    show()
    screen.getByRole('heading', { name: fillText(texts.defaultTitle, { subject: 'فقه' }) })
    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'))
    expect(links).toEqual([
      '/admin/books/files/new', '/api/books/files/new/download',
      '/admin/books/files/old', '/api/books/files/old/download',
    ])
    expect(screen.getAllByRole('link').every((link) => !link.hasAttribute('download'))).toBe(true)
    expect(screen.queryByRole('button', { name: /حذف/ })).toBeNull()
    // Only the older file can be used again
    expect(screen.getAllByRole('button', { name: new RegExp(texts.restore) })).toHaveLength(1)
  })

  it.each([
    [false, texts.hide, true],
    [true, texts.show, false],
  ])('hides and shows only from the dialog', async (hidden, label, next) => {
    show({ hidden })
    await press(new RegExp(label))
    expect(setBookEditionHidden).not.toHaveBeenCalled()
    await confirm(label)
    expect(setBookEditionHidden).toHaveBeenCalledExactlyOnceWith({ ...base, editionId: 'e1', hidden: next })
    expect(done).toHaveBeenCalledWith(texts.admin.saved)
  })

  it('uses an older file again only from the dialog, and "back" changes nothing', async () => {
    show()
    await press(new RegExp(texts.restore))
    await press(messages.ui.cancel, screen.getByRole('dialog'))
    expect(restoreBookFile).not.toHaveBeenCalled()
    await press(new RegExp(texts.restore))
    within(screen.getByRole('dialog')).getByText('old.pdf')
    await confirm(texts.restore)
    expect(restoreBookFile).toHaveBeenCalledExactlyOnceWith({ ...base, fileId: 'old' })
  })

  it('saves a title without a preview of classes', async () => {
    show()
    await press(new RegExp(texts.admin.editEdition))
    await change(texts.bookTitle, 'المختصر')
    await press(messages.ui.save)
    expect(updateBookEdition).not.toHaveBeenCalled()
    await confirm(messages.ui.save)
    expect(previewBookChange).not.toHaveBeenCalled()
    expect(updateBookEdition).toHaveBeenCalledWith({ ...base, editionId: 'e1', title: 'المختصر', startYearId: 'y1' })
  })

  it('shows the classes before the start year moves', async () => {
    show()
    await press(new RegExp(texts.admin.editEdition))
    await change(texts.admin.startYear, 'y2')
    await press(messages.ui.save)
    expect(previewBookChange).toHaveBeenCalledWith({
      subjectId: 's1', change: { kind: 'move', editionId: 'e1', startYearId: 'y2' },
    })
    within(screen.getByRole('dialog')).getByText(texts.admin.noClasses)
    await confirm(messages.ui.save)
    expect(updateBookEdition).toHaveBeenCalledWith({ ...base, editionId: 'e1', title: '', startYearId: 'y2' })
  })

  it('shows a taken year beside the field', async () => {
    vi.mocked(previewBookChange).mockResolvedValue({ success: false, error: 'books.yearTaken', field: 'startYearId' })
    show()
    await press(new RegExp(texts.admin.editEdition))
    await change(texts.admin.startYear, 'y2')
    await press(messages.ui.save)
    expect(screen.getByRole('alert').textContent).toBe(texts.yearTaken)
    expect(screen.getByLabelText(new RegExp(texts.admin.startYear)).getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('has no field for a start year in the first edition', async () => {
    show({ startYearId: null, startYear: null })
    await press(new RegExp(texts.admin.editEdition))
    expect(screen.queryByLabelText(new RegExp(texts.admin.startYear))).toBeNull()
  })
})
