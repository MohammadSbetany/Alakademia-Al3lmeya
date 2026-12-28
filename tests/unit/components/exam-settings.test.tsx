// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddExam } from '@/components/exams/AddExam'
import { ExamActions, type PublishSummary } from '@/components/exams/ExamActions'
import { ExamSettings, type SettingsValues } from '@/components/exams/ExamSettings'
import { fillText, messages } from '@/lib/i18n'

const actions = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), publish: vi.fn(), unpublish: vi.fn(), cancel: vi.fn(), restore: vi.fn(), push: vi.fn(),
}))
vi.mock('@/app/actions/exams', () => ({
  createExamAction: actions.create, updateExamAction: actions.update, publishExamAction: actions.publish,
  unpublishExamAction: actions.unpublish, cancelExamAction: actions.cancel, restoreExamAction: actions.restore,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ push: actions.push }) }))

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

const texts = messages.exams
const labels = messages.examsNew
const OK = { success: true as const, data: null }
const button = (name: string) => screen.getByRole('button', { name })
const field = (label: string) => screen.getByLabelText(label, { exact: false }) as HTMLInputElement
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
const startDay = `${labels.day}: ${labels.start}`

const saved: SettingsValues = {
  name: 'الوحدة', start: { day: '2026-11-10', time: '11:00' }, end: { day: '2026-11-10', time: '14:00' },
  duration: '60', shuffleQuestions: false, shuffleOptions: false,
}
const settings = (props: Partial<Parameters<typeof ExamSettings>[0]> = {}) => (
  <ExamSettings examId="e" saved={saved} datesEditable {...props} />
)

describe('the settings', () => {
  it('sends what the page showed and what was typed', async () => {
    actions.update.mockResolvedValue(OK)
    render(settings())
    type(startDay, '2026-11-09')
    fireEvent.click(screen.getByLabelText(texts.shuffleOptions))
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(labels.saved)
    expect(actions.update).toHaveBeenCalledWith({
      examId: 'e', seen: saved, confirmed: [],
      wanted: { ...saved, start: { day: '2026-11-09', time: '11:00' }, shuffleOptions: true },
    })
  })

  it('has no name for an official exam, and no dates for who cannot set them (9.2)', () => {
    render(settings({ saved: { ...saved, name: null }, datesEditable: false }))
    expect(screen.queryByLabelText(labels.name, { exact: false })).toBeNull()
    expect(screen.queryByLabelText(startDay)).toBeNull()
    expect(field(labels.duration).value).toBe('60')
  })

  it('keeps the values after an error and after a lost connection (3.9)', async () => {
    actions.update.mockResolvedValue({ success: false, error: 'exams.durationInvalid', field: 'duration' })
    render(settings())
    type(labels.duration, '700')
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(texts.durationInvalid)
    expect(field(labels.duration).getAttribute('aria-invalid')).toBe('true')
    actions.update.mockRejectedValue(new Error('offline'))
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(messages.questionBank.connectionLost)
    expect(field(labels.duration).value).toBe('700')
  })

  it('takes newer values of the page for untouched fields only (8.12)', async () => {
    actions.update.mockResolvedValue(OK)
    const { rerender } = render(settings())
    type(labels.duration, '45')
    rerender(settings({ saved: { ...saved, name: 'اسم آخر', duration: '90' } }))
    expect(field(labels.name).value).toBe('اسم آخر')
    expect(field(labels.duration).value).toBe('45')
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(labels.saved)
    // What was shown before the change of the duration, so the server sees that both changed it
    expect(actions.update.mock.calls[0][0].seen).toEqual({ ...saved, name: 'اسم آخر' })
  })
})

const summary: PublishSummary = {
  name: texts.type.MIDTERM, classes: 'صف ١', start: 'البدء', end: 'الختام', duration: 60, questions: 3, points: '3',
  intro: 2, startsAt: '2020-01-01T00:00:00.000Z', now: '2026-11-10T09:00:00.000Z',
}
const none = { publish: false, unpublish: false, cancel: false, restore: false }
const actionsOf = (allowed: Partial<typeof none>, extra: Partial<PublishSummary> = {}, started = false) =>
  render(<ExamActions examId="e" started={started} allowed={{ ...none, ...allowed }} summary={{ ...summary, ...extra }} />)
const dialog = () => within(screen.getByRole('dialog'))

describe('the actions', () => {
  it('shows everything of 9.5 before publishing, and the error of the server', async () => {
    actions.publish.mockResolvedValue({ success: false, error: 'exams.cannotPublish', params: { list: 'المدة' } })
    actionsOf({ publish: true })
    fireEvent.click(button(texts.action.publish))
    const shown = screen.getByRole('dialog').textContent!
    for (const part of [
      summary.name, summary.classes, summary.start, summary.end, '60', fillText(messages.questionBankNew.count, { count: 3 }),
      fillText(labels.totalPoints, { points: '3' }), fillText(labels.introCount, { count: 2 }), texts.startsNow,
    ]) {
      expect(shown).toContain(part)
    }
    fireEvent.click(dialog().getByRole('button', { name: texts.action.publish }))
    expect((await dialog().findByRole('alert')).textContent).toBe(fillText(texts.cannotPublish, { list: 'المدة' }))
    expect(actions.publish).toHaveBeenCalledWith({ examId: 'e' })
  })

  it('does not say "starts at once" for a later start', () => {
    actionsOf({ publish: true }, { startsAt: '2099-01-01T00:00:00.000Z', intro: 0 })
    fireEvent.click(button(texts.action.publish))
    expect(screen.getByRole('dialog').textContent).not.toContain(texts.startsNow)
  })

  it('knows from the server whether the exam starts at once, also with a wrong clock on the phone', () => {
    const says = (startsAt: string, phone: string) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(phone) })
      try {
        actionsOf({ publish: true }, { startsAt })
        vi.advanceTimersByTime(60_000) // The page was open for a minute
        fireEvent.click(button(texts.action.publish))
        return screen.getByRole('dialog').textContent!.includes(texts.startsNow)
      } finally {
        vi.useRealTimers()
        cleanup()
      }
    }
    for (const phone of ['2026-11-10T06:00:00Z', '2026-11-10T09:00:00Z', '2026-11-10T12:00:00Z']) {
      expect([says('2026-11-10T09:01:00.000Z', phone), says('2026-11-10T09:02:00.000Z', phone)]).toEqual([true, false])
    }
  })

  it('cancels after the confirmation, and again with the warning (10.8)', async () => {
    const warnings = [{ student: null, warnings: [{ code: 'W31', params: {} }], fingerprint: 'f' }]
    actions.cancel.mockResolvedValueOnce({ success: false, warnings }).mockResolvedValueOnce(OK)
    actionsOf({ cancel: true })
    fireEvent.click(button(texts.action.cancel))
    fireEvent.click(dialog().getByRole('button', { name: texts.action.cancel }))
    await screen.findByText(messages.warning.W31)
    fireEvent.click(dialog().getByRole('button', { name: messages.warning.continue }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(actions.cancel).toHaveBeenLastCalledWith({ examId: 'e', confirmed: ['f'] })
  })

  it.each([
    [false, labels.confirm.restoreDraft],
    [true, labels.confirm.restorePublished],
  ])('says how a cancelled exam comes back (10.10)', (started, text) => {
    actionsOf({ restore: true }, {}, started)
    fireEvent.click(button(texts.action.undo))
    expect(screen.getByRole('dialog').textContent).toContain(text)
  })
})

describe('a new exam', () => {
  it('asks a name and a percentage, and opens the new exam', async () => {
    actions.create.mockResolvedValue({ success: true, data: { id: 'new' } })
    render(<AddExam area="admin" offeringId="o" />)
    fireEvent.click(button(texts.action.add))
    type(labels.name, 'الأول')
    type(labels.percentage, '10')
    fireEvent.click(button(messages.ui.save))
    await waitFor(() => expect(actions.push).toHaveBeenCalledWith('/admin/exams/new'))
    expect(actions.create).toHaveBeenCalledWith({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/), offeringId: 'o', name: 'الأول', type: 'ADDITIONAL', percentage: '10', confirmed: [],
    })
  })

  it('a teacher adds only a demo exam, without a percentage (7.3)', async () => {
    actions.create.mockResolvedValue({ success: false, error: 'exams.nameTaken', field: 'name' })
    render(<AddExam area="teacher" offeringId="o" />)
    expect(screen.queryByRole('button', { name: texts.action.add })).toBeNull()
    fireEvent.click(button(texts.action.addDemo))
    expect(screen.queryByLabelText(labels.percentage, { exact: false })).toBeNull()
    type(labels.name, 'تجربة')
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(texts.nameTaken)
    expect(field(labels.name).value).toBe('تجربة')
    expect(actions.create.mock.calls[0][0]).toMatchObject({ type: 'DEMO', percentage: null })
  })
})
