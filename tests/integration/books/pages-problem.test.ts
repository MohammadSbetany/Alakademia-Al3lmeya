import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProblemPage from '@/app/books/problem/page'
import { messages } from '@/lib/i18n'
import { logInAs } from '../setup/log-in'

// The navigation needs a request of Next.js
vi.mock('@/components/layout/Navigation', () => ({ Navigation: () => null }))

beforeEach(clearCookies)

const texts = messages.books
const open = async (reason?: string | string[]) =>
  renderToStaticMarkup(await ProblemPage({ searchParams: Promise.resolve({ reason }) }))

describe('the page after a refused download', () => {
  it.each([
    ['hidden', texts.hidden],
    ['updated', texts.updated],
    ['storage', texts.openFailed],
    ['<b>x</b>', texts.openFailed],
    ['toString', texts.openFailed],
    [undefined, texts.openFailed],
  ])('shows one fixed text for %s, with a link back', async (reason, text) => {
    await logInAs('STUDENT')
    const html = await open(reason)
    expect(html).toContain(`>${text}</h1>`)
    expect(html).toContain('href="/student/dashboard"')
    expect(html).not.toContain('<b>')
  })

  it('takes a reason that is given twice as unknown', async () => {
    await logInAs('TEACHER')
    expect(await open(['hidden', 'updated'])).toContain(`>${texts.openFailed}</h1>`)
  })

  it('sends a visitor to the login', async () => {
    expect(await redirectOf(() => open('hidden'))).toBe('/login')
  })
})
