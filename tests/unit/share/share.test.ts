// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyText, openShareWindow, saveFile } from '@/components/share/share'
import { whatsAppAddress } from '@/lib/share'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'execCommand')
  document.body.replaceChildren()
})

/** jsdom has no execCommand. This one does what a browser does: it says that the selection is copied */
function oldCopy(allowed = true) {
  const copied: string[] = []
  const command = vi.fn(() => {
    if (!allowed) return false
    const event = new Event('copy', { bubbles: true, cancelable: true })
    Object.assign(event, { clipboardData: { setData: (_: string, text: string) => copied.push(text) } })
    document.activeElement!.dispatchEvent(event)
    return event.defaultPrevented
  })
  Object.assign(document, { execCommand: command })
  return copied
}

describe('whatsAppAddress', () => {
  const BEGIN = 'https://wa.me/?text='

  it('is a link up to 2,000 characters, and nothing above', () => {
    const room = 2000 - BEGIN.length
    expect(whatsAppAddress('a'.repeat(room))).toHaveLength(2000)
    expect(whatsAppAddress('a'.repeat(room + 1))).toBeNull()
    // An Arabic letter needs six characters of the address
    expect(whatsAppAddress('\u0645'.repeat(330))).toHaveLength(2000)
    expect(whatsAppAddress('\u0645'.repeat(331))).toBeNull()
  })

  it('gives back the same text, and has nothing else', () => {
    const text = '\u200F1. محمد & علي #1 ?a=b +%20\n\n\u200Fبارك الله فيكم'
    const { origin, pathname, hash, searchParams } = new URL(whatsAppAddress(text)!)
    expect([origin, pathname, hash]).toEqual(['https://wa.me', '/', ''])
    expect([...searchParams]).toEqual([['text', text]])
  })
})

describe('copyText', () => {
  const TEXT = '\u200Fسطر\n\n\u200F1. اسم  آخر'

  it('uses the clipboard of the browser', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await copyText(TEXT)).toBe(true)
    expect(writeText.mock.calls).toEqual([[TEXT]])
  })

  it.each([
    ['without HTTPS', {}],
    ['when the browser refuses', { clipboard: { writeText: async () => { throw new Error('denied') } } }],
  ])('copies exactly the text in the old way %s, and leaves nothing behind', async (_, navigator) => {
    vi.stubGlobal('navigator', navigator)
    const copied = oldCopy()
    const button = document.body.appendChild(document.createElement('button'))
    button.focus()
    expect(await copyText(TEXT)).toBe(true)
    expect(copied).toEqual([TEXT])
    expect([...document.body.children]).toEqual([button])
    expect(document.activeElement).toBe(button)
  })

  it('says when both ways are refused', async () => {
    vi.stubGlobal('navigator', {})
    expect(await copyText(TEXT)).toBe(false) // No execCommand at all
    oldCopy(false)
    expect(await copyText(TEXT)).toBe(false)
    expect(document.querySelector('textarea')).toBeNull()
  })
})

describe('openShareWindow', () => {
  const file = new File(['x'], 'a.pdf', { type: 'application/pdf' })
  const refuse = (name: string) => async () => { throw new DOMException('', name) }

  it('gives the window only the text or only the file', async () => {
    const share = vi.fn(async () => {})
    vi.stubGlobal('navigator', { share, canShare: () => true })
    expect(await openShareWindow({ text: 'abc' })).toBe('shared')
    expect(await openShareWindow({ files: [file] })).toBe('shared')
    expect(share.mock.calls).toEqual([[{ text: 'abc' }], [{ files: [file] }]])
  })

  it('knows a closed window from one that cannot open', async () => {
    vi.stubGlobal('navigator', { share: refuse('AbortError') })
    expect(await openShareWindow({ text: 'abc' })).toBe('closed')
    vi.stubGlobal('navigator', { share: refuse('NotAllowedError') })
    expect(await openShareWindow({ text: 'abc' })).toBe('impossible')
    vi.stubGlobal('navigator', {})
    expect(await openShareWindow({ text: 'abc' })).toBe('impossible')
  })

  it('does not offer a file to a browser that shares only texts', async () => {
    const share = vi.fn(async () => {})
    for (const canShare of [undefined, () => false]) {
      vi.stubGlobal('navigator', { share, canShare })
      expect(await openShareWindow({ files: [file] })).toBe('impossible')
    }
    expect(share).not.toHaveBeenCalled()
  })
})

it('saves a file under its name', () => {
  vi.useFakeTimers()
  const [createObjectURL, revokeObjectURL] = [vi.fn(() => 'blob:x'), vi.fn()]
  Object.assign(URL, { createObjectURL, revokeObjectURL })
  const clicked: string[][] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push([this.href, this.download])
  })
  saveFile(new File(['x'], 'الفقه.pdf'))
  expect(clicked).toEqual([['blob:x', 'الفقه.pdf']])
  expect(document.querySelector('a')).toBeNull()
  expect(revokeObjectURL).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:x')
  vi.useRealTimers()
})
