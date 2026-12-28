// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShareText } from '@/components/share/ShareText'
import { messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const texts = messages.readyResults
const SHORT = '\u200Fالصف: الأولى\n\n\u200F1. محمد علي'
const LONG = `${SHORT}\n`.repeat(30)
const spoken = () => screen.getAllByRole('status').map((element) => element.textContent).filter(Boolean)
const tap = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name: `${name}: x` })) })
const failed = async () => { throw new Error('denied') }

it('shows the whole text with its lines', () => {
  const { container } = render(<ShareText name="x" text={LONG} />)
  const preview = container.querySelector('p[dir=rtl]')!
  expect(preview.textContent).toBe(LONG)
  expect(preview.className).toContain('whitespace-pre-wrap')
})

it('shares a short text with a normal link in a new tab, and only the text', () => {
  render(<ShareText name="x" text={SHORT} />)
  const link = screen.getByRole<HTMLAnchorElement>('link', { name: `${texts.share}: x` })
  expect([...new URL(link.href).searchParams]).toEqual([['text', SHORT]])
  expect(link.href).not.toContain(location.host)
  expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer'])
})

describe('a long text', () => {
  it('opens the share window with the whole text, without the address of the page', async () => {
    const share = vi.fn(async () => {})
    vi.stubGlobal('navigator', { share })
    render(<ShareText name="x" text={LONG} />)
    expect(screen.queryByRole('link')).toBeNull()
    await tap(texts.share)
    expect(share.mock.calls).toEqual([[{ text: LONG }]])
    expect(spoken()).toEqual([])
  })

  it('shows no error when the window is closed, and copies nothing', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', {
      share: async () => { throw new DOMException('', 'AbortError') }, clipboard: { writeText },
    })
    render(<ShareText name="x" text={LONG} />)
    await tap(texts.share)
    expect(spoken()).toEqual([])
    expect(writeText).not.toHaveBeenCalled()
  })

  it.each([['missing', undefined], ['refused', failed]])('is copied when the window is %s', async (_, share) => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { share, clipboard: { writeText } })
    render(<ShareText name="x" text={LONG} />)
    await tap(texts.share)
    expect(writeText.mock.calls).toEqual([[LONG]])
    expect(spoken()).toEqual([texts.longCopied])
  })
})

it('copies exactly the text', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<ShareText name="x" text={SHORT} />)
  await tap(texts.copy)
  expect(writeText.mock.calls).toEqual([[SHORT]])
  expect(spoken()).toEqual([texts.copied])
})

it.each([SHORT, LONG])('selects the whole text when nothing can be copied', async (text) => {
  vi.stubGlobal('navigator', { clipboard: { writeText: failed } })
  render(<ShareText name="x" text={text} />)
  await tap(texts.copy)
  expect(spoken()).toEqual([texts.copyFailed])
  expect(getSelection()!.toString()).toBe(text)
})
