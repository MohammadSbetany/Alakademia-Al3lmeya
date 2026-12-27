import { expect, type Page } from '@playwright/test'
import { db } from './db'

/**
 * Keeps every answer that the page gets. check() fails when one of them holds one of the full
 * ID numbers, or the HMAC of any account.
 */
export function watchResponses(page: Page) {
  const bodies: { url: string; body: Promise<string> }[] = []
  page.on('response', (response) => {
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
