// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { ExamLink } from '@/components/exams/ExamLink'
import { messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const texts = messages.examLink
const ID = '0b9f8d3e-5b0f-4c2e-9a51-3f8f0d1c2b3a'
const link = <ExamLink examId={ID} name="A & B" subject="Fiqh #1" endsAt="2026-12-27T16:30:00Z" />
// The end is shown in the time of Hebron, at 6:30 in the evening
const MESSAGE = `A & B - Fiqh #1\nينتهي بتاريخ 27\u00A0كانون الأول 2026 في 6:30\u00A0م\n${location.origin}/exams/${ID}`
const spoken = () => screen.getAllByRole('status').map((element) => element.textContent).filter(Boolean)
const copy = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: texts.copy })) })

it('shares three lines in a new tab, without the page it came from', () => {
  render(link)
  const share = screen.getByRole<HTMLAnchorElement>('link', { name: texts.share })
  expect(share.href.startsWith('https://wa.me/?text=')).toBe(true)
  const { searchParams } = new URL(share.href)
  expect([...searchParams]).toEqual([['text', MESSAGE]])
  expect(share.target).toBe('_blank')
  expect(share.rel).toContain('noreferrer')
  // The server does not know the address of the site: it only keeps the place of the buttons
  expect(renderToString(link)).toBe('<div aria-hidden="true" class="h-25 sm:h-11"></div>')
})

it('copies the same text', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(link)
  await copy()
  expect(writeText).toHaveBeenCalledWith(MESSAGE)
  expect(spoken()).toEqual([texts.copied])
})

it.each([
  ['the browser refuses', { clipboard: { writeText: async () => { throw new Error('denied') } } }],
  ['there is no clipboard, for example without HTTPS', {}],
])('shows the text to select when %s', async (_, navigator) => {
  vi.stubGlobal('navigator', navigator)
  const { container } = render(link)
  await copy()
  expect(spoken()).toEqual([texts.copyFailed])
  expect(container.querySelector('.select-all')!.textContent).toBe(MESSAGE)
})

it('copies also without HTTPS, where a browser has only the old way', async () => {
  vi.stubGlobal('navigator', {})
  const copied: string[] = []
  const execCommand = () => {
    copied.push((document.activeElement as HTMLTextAreaElement).value)
    return true
  }
  Object.assign(document, { execCommand })
  render(link)
  await copy()
  Reflect.deleteProperty(document, 'execCommand')
  expect(copied).toEqual([MESSAGE])
  expect(spoken()).toEqual([texts.copied])
})
