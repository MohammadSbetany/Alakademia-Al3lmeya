// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ImportUpload } from '@/components/question-bank/ImportUpload'
import { messages } from '@/lib/i18n'
import { MAX_FILE_BYTES } from '@/lib/question-import/limits'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/' }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const request = vi.fn()
const assign = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('location', { assign })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const texts = messages.questionImport
const button = () => screen.getByRole('button') as HTMLButtonElement
const input = () => screen.getByLabelText(messages.examsNew.chooseFile) as HTMLInputElement
const json = (body: unknown) => Response.json(body)
const file = (size = 3) => Object.defineProperty(new File(['abc'], 'أسئلة 1.docx'), 'size', { value: size })

function choose(chosen = file()) {
  render(<ImportUpload subjectId="s" />)
  fireEvent.change(input(), { target: { files: [chosen] } })
  return chosen
}

describe('the upload of a Word file', () => {
  it('sends the file as it is, with its name, and opens the preview', async () => {
    request.mockResolvedValue(json({ success: true, data: { previewId: 'p' } }))
    const chosen = choose()
    fireEvent.click(button())
    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/question-bank/s/import/p'))
    expect(request).toHaveBeenCalledWith('/api/subjects/s/question-imports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'x-file-name': encodeURIComponent('أسئلة 1.docx') },
      body: chosen,
      redirect: 'manual',
      signal: expect.any(AbortSignal),
    })
  })

  it.each(['notDocx', 'tooLarge', 'password', 'damaged', 'noQuestions', 'tooMany'] as const)(
    'shows the text of "%s" (6.2)',
    async (error) => {
      request.mockResolvedValue(json({ success: false, error: `questionImport.${error}` }))
      choose()
      fireEvent.click(button())
      await screen.findByText(texts[error])
      expect(push).not.toHaveBeenCalled()
    }
  )

  it('has its own Arabic file button, and shows the chosen name', () => {
    render(<ImportUpload subjectId="s" />)
    expect(screen.getByText(messages.ui.noFile)).toBeDefined()
    fireEvent.change(input(), { target: { files: [file()] } })
    expect(screen.getByText('أسئلة 1.docx').tagName).toBe('BDI')
    expect(input().type).toBe('file')
  })

  it('does not send a file that is too large', () => {
    choose(file(MAX_FILE_BYTES + 1))
    fireEvent.click(button())
    expect(screen.getByText(texts.tooLarge)).toBeDefined()
    expect(request).not.toHaveBeenCalled()
  })

  it('says that it reads the file, and sends once for a double tap', async () => {
    request.mockReturnValue(new Promise(() => {}))
    choose()
    fireEvent.click(button())
    fireEvent.click(button())
    fireEvent.submit(button().closest('form')!)
    await screen.findByText(messages.examsNew.reading)
    expect(request).toHaveBeenCalledOnce()
  })

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['an error of the server', () => Promise.resolve(new Response(null, { status: 500 }))],
  ])('keeps the chosen file with %s, for a second try', async (_name, answer) => {
    request.mockImplementationOnce(answer).mockResolvedValue(json({ success: true, data: { previewId: 'p' } }))
    choose()
    fireEvent.click(button())
    await screen.findByText(messages.questionBank.connectionLost)
    fireEvent.click(button())
    await waitFor(() => expect(push).toHaveBeenCalled())
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('goes to the login when the session has ended', async () => {
    request.mockResolvedValue({ type: 'opaqueredirect' })
    choose()
    fireEvent.click(button())
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login?expired=1'))
    expect(push).not.toHaveBeenCalled()
  })
})
