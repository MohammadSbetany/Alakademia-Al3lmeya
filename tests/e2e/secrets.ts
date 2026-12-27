import { expect, type Page, type Response } from '@playwright/test'
import { db } from './db'

/**
 * Answers without a body that a test can wait for. Chromium never gives the one of a request with `keepalive` (the last
 * page of a book), or of a page loaded in advance that the request limit refused, because nothing reads it. That
 * answer (429) is made before any work, and is always the same short text
 */
const neverEnds = (response: Response) => response.status() === 429 || response.url().endsWith('/position')

/**
 * Keeps every answer that the page gets. check() fails when one of them holds one of the full
 * ID numbers, or the HMAC of any account.
 */
export function watchResponses(page: Page) {
  const bodies: { url: string; body: Promise<string> }[] = []
  page.on('response', (response) => {
    if (neverEnds(response)) return
    // A redirect and an answer that the browser dropped have no body
    bodies.push({ url: response.url(), body: response.text().catch(() => '') })
  })

  return {
    async check(idNumbers: string[]) {
      const users = await db.user.findMany({ select: { idNumberHmac: true } })
      let read = 0
      for (const { url, body } of bodies) {
        const text = await body
        if (text) read++
        const hmacs = users.filter(({ idNumberHmac }) => text.includes(idNumberHmac))
        expect(hmacs.length, `an HMAC in ${url}`).toBe(0)
        // The built files are made before any account, and long numbers in them are only numbers
        if (url.includes('/_next/static/')) continue
        const found = idNumbers.filter((idNumber) => text.includes(idNumber))
        expect(found, `a full ID number in ${url}`).toEqual([])
      }
      expect(read).toBeGreaterThan(0)
    },
  }
}

/**
 * Chromium reads an answer of the router (text/x-component has no charset) as Windows-1252, so an Arabic name in it
 * looks different. Latin-1 only differs in a few signs, and which of the two comes depends on the version
 */
const spellings = (value: string) => {
  const bytes = Buffer.from(value, 'utf8')
  return [value, bytes.toString('latin1'), new TextDecoder('windows-1252').decode(bytes)]
}

/** Keeps the text of every answer to this page, without the built files, which hold every message */
export function watchBodies(page: Page) {
  const bodies: { router: boolean; body: Promise<string> }[] = []
  page.on('response', (response) => {
    if (response.url().includes('/_next/static/') || neverEnds(response)) return
    const router = (response.headers()['content-type'] ?? '').includes('text/x-component')
    bodies.push({ router, body: response.text().catch(() => '') })
  })
  /** `routed`: a name that the page got by a click. It proves that the search would find a hidden one there too */
  return async (hidden: string[], routed: string) => {
    const texts = await Promise.all(bodies.map(async ({ router, body }) => ({ router, text: await body })))
    const has = (all: typeof texts, value: string) => all.some(({ text }) => spellings(value).some((x) => text.includes(x)))
    expect(has(texts.filter(({ router }) => router), routed), 'a name in an answer of the router').toBe(true)
    expect(hidden.filter((value) => has(texts, value)), 'data that this role must not get').toEqual([])
  }
}
