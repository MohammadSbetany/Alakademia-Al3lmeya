// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IntroForm } from '@/components/exams/IntroForm'
import { IntroList } from '@/components/exams/IntroList'
import { fillText, messages } from '@/lib/i18n'

const actions = vi.hoisted(() => ({ save: vi.fn(), sources: vi.fn(), of: vi.fn() }))
vi.mock('@/app/actions/exam-intro', () => ({ saveIntroAction: actions.save }))
vi.mock('@/app/actions/exams', () => ({
  introSourcesAction: actions.sources,
  introOfAction: actions.of,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const texts = messages.examIntro
const labels = messages.examIntroNew
const { addIntro, addBox, action, questionText } = messages.examsNew
const SAVE = `${messages.ui.save}: ${messages.examIntro.title}`
const button = (name: string) => screen.getByRole('button', { name })
const fields = () => screen.getAllByLabelText(questionText, { exact: false }) as HTMLTextAreaElement[]
const boxes = () => screen.queryAllByLabelText(new RegExp(`^${fillText(labels.box, { number: '\\d' })}`)) as HTMLTextAreaElement[]
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } })
const name = (number: number) => fillText(labels.question, { number })

const saved = [
  { id: 'a', type: 'OPEN' as const, text: 'الأول', boxes: [], required: false },
  { id: 'b', type: 'CHECKBOXES' as const, text: 'الثاني', boxes: ['أوافق'], required: true },
]
const open = (intro: Parameters<typeof IntroForm>[0]['intro'] = saved) => render(<IntroForm examId="e" intro={intro} />)
const sentQuestions = () => actions.save.mock.calls.at(-1)![0].questions

describe('the form of the questions before the exam', () => {
  it('saves both types in their order, with "required", and then knows the new rows', async () => {
    actions.save.mockResolvedValue({ success: true, data: { ids: ['b', 'c', 'd'] } })
    open()
    fireEvent.click(button(addIntro))
    type(fields()[2], 'الثالث')
    fireEvent.change(screen.getAllByRole('combobox')[2], { target: { value: 'CHECKBOXES' } })
    type(boxes()[1], 'قرأت')
    fireEvent.click(screen.getAllByRole('button', { name: addBox })[1])
    type(boxes()[2], 'أقر')
    fireEvent.click(screen.getAllByRole('checkbox', { name: texts.required })[2])
    fireEvent.click(button(`${action.up}: ${name(2)}`))
    fireEvent.click(button(`${labels.remove}: ${name(2)}`))
    fireEvent.click(button(SAVE))
    await screen.findByText(labels.saved)
    expect(actions.save.mock.calls[0][0]).toMatchObject({ examId: 'e', seen: ['a', 'b'] })
    // The action takes no other field: one more, and every save is refused as an old page
    expect(Object.keys(actions.save.mock.calls[0][0])).toEqual(['examId', 'seen', 'questions'])
    expect(sentQuestions()).toEqual([
      { id: 'b', type: 'CHECKBOXES', text: 'الثاني', boxes: ['أوافق'], required: true },
      { id: null, type: 'CHECKBOXES', text: 'الثالث', boxes: ['قرأت', 'أقر'], required: true },
    ])
    fireEvent.click(button(SAVE))
    await waitFor(() => expect(actions.save).toHaveBeenCalledTimes(2))
    expect(actions.save.mock.calls[1][0].seen).toEqual(['b', 'c', 'd'])
  })

  it.each([
    ['questionBank.textRequired', messages.questionBank.textRequired, 'text'],
    ['examIntro.boxRequired', texts.boxRequired, 'box'],
  ])('shows %s beside its question and keeps the values (16.4)', async (error, text, where) => {
    actions.save.mockResolvedValue({ success: false, error, field: '1' })
    open([saved[0], { ...saved[1], text: where === 'text' ? '' : 'الثاني', boxes: [where === 'box' ? '' : 'أوافق'] }])
    fireEvent.click(button(SAVE))
    const message = await screen.findByText(text)
    expect(message.closest('fieldset')!.querySelector('legend')!.textContent).toBe(name(2))
    expect(screen.getAllByText(text)).toHaveLength(1)
    expect(fields()[0].value).toBe('الأول')
    await waitFor(() => expect(document.activeElement).toBe(where === 'text' ? fields()[1] : boxes()[0]))
  })

  it('says that there are too many, and allows no more than 10', async () => {
    actions.save.mockResolvedValue({ success: false, error: 'examIntro.tooMany' })
    open(Array.from({ length: 10 }, (_, i) => ({ ...saved[0], id: String(i) })))
    expect((button(addIntro) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(button(SAVE))
    await screen.findByText(texts.tooMany)
  })

  it('only fills the form with the questions of another exam (16.5)', async () => {
    actions.sources.mockResolvedValue({ success: true, data: { rows: [{ id: 'x', label: 'امتحان نصفي' }], page: 1, pages: 2 } })
    actions.of.mockResolvedValue({ success: true, data: { questions: [{ type: 'OPEN', text: 'منسوخ', boxes: [], required: true }] } })
    open()
    fireEvent.click(button(texts.copy))
    fireEvent.click(await screen.findByRole('button', { name: 'امتحان نصفي' }))
    await waitFor(() => expect(fields().map((f) => f.value)).toEqual(['الأول', 'الثاني', 'منسوخ']))
    expect(actions.sources).toHaveBeenCalledWith({ examId: 'e', allSubjects: false, page: 1 })
    expect(actions.of).toHaveBeenCalledWith({ examId: 'x' })
    expect(actions.save).not.toHaveBeenCalled()
  })

  it('keeps the values without a connection', async () => {
    actions.save.mockRejectedValue(new TypeError('Failed to fetch'))
    open()
    type(fields()[0], 'معدل')
    fireEvent.click(button(SAVE))
    await screen.findByText(messages.questionBank.connectionLost)
    expect(fields()[0].value).toBe('معدل')
  })

  it('is only text for a teacher', () => {
    render(<IntroList questions={saved} />)
    for (const text of ['الأول', 'أوافق', texts.open, texts.checkboxes, texts.required]) expect(screen.getByText(text)).toBeDefined()
    expect(document.querySelector('input, textarea, select, button')).toBeNull()
  })
})
