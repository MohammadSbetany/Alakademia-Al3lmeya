import { PassThrough } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { askValues } from '../../../scripts/ask-values'

const ID = '123456789'
const real = Object.getOwnPropertyDescriptor(process, 'stdin')!
afterEach(() => {
  Object.defineProperty(process, 'stdin', real)
  vi.restoreAllMocks()
})

/** A terminal on which a person types these parts. Returns the answers and everything that was shown */
async function onTerminal(parts: string[]) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} })
  Object.defineProperty(process, 'stdin', { value: stdin, configurable: true })
  let shown = ''
  vi.spyOn(process.stderr, 'write').mockImplementation((text) => {
    shown += text
    return true
  })
  const answers = askValues([{ prompt: 'Name: ' }, { prompt: 'Phone: ' }, { prompt: 'ID: ', secret: true }])
  for (const part of parts) {
    stdin.write(part)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return { answers: await answers, shown }
}

it('shows what is typed, but never the secret answer, also when all lines are pasted at once', async () => {
  const typed = await onTerminal(['Ali\r', '0599000001\r', `${ID}\r`])
  expect(typed.shown).toContain('Name: Ali')
  expect(typed.shown).toContain('Phone: 0599000001')
  for (const parts of [[`Ali\r0599000001\r${ID}\r`], [`Ali\r0599000001\r${ID}`, '\r'], ['Ali\r', `0599000001\r${ID.slice(0, 4)}`, `${ID.slice(4)}\r`]]) {
    const { answers, shown } = await onTerminal(parts)
    expect(answers).toEqual(['Ali', '0599000001', ID])
    expect(shown).toContain('ID: ')
    expect(shown).not.toMatch(/1234|6789/)
  }
  expect(typed.shown).not.toMatch(/1234|6789/)
})
