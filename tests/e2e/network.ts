import { setTimeout as sleep } from 'node:timers/promises'
import type { Page, Request, Route } from '@playwright/test'

// Bad connections for the browser tests. Only Chromium can be made slow

/** Mobile data at the edge of a village, on an old phone */
export async function slowPhone(page: Page) {
  const browser = await page.context().newCDPSession(page)
  await browser.send('Network.enable')
  await browser.send('Network.emulateNetworkConditions', {
    offline: false, latency: 400, downloadThroughput: 400_000 / 8, uploadThroughput: 400_000 / 8,
  })
  await browser.send('Emulation.setCPUThrottlingRate', { rate: 4 })
}

type Which = (request: Request) => boolean

export const isAction: Which = (request) => request.method() === 'POST' && 'next-action' in request.headers()
/** The data of a page that Next.js asks for: a tapped link or a refresh, not a page that the browser opens */
export const isPageData: Which = (request) => {
  const headers = request.headers()
  return request.method() === 'GET' && 'rsc' in headers && !('next-router-prefetch' in headers)
}
export const isSiteCode: Which = (request) => /\/_next\/static\/chunks\/[^/]+\.js$/.test(new URL(request.url()).pathname)
export const isApi: Which = (request) => new URL(request.url()).pathname.startsWith('/api/')

/** Does this with the requests that fit, until it is stopped. Counts them */
export async function meddle(page: Page, which: Which, what: (route: Route, number: number) => unknown) {
  const seen = { count: 0, stop: () => page.unroute('**/*', handler) }
  const handler = (route: Route) => (which(route.request()) ? what(route, ++seen.count) : route.fallback())
  await page.route('**/*', handler)
  return seen
}

/** The request does not arrive */
export const lost = (route: Route) => route.abort('connectionreset')
/** The site does what it was asked, and the answer does not arrive */
export const answerLost = async (route: Route) => {
  await route.fetch()
  await route.abort('connectionreset')
}
/** The connection swallows the request: no answer and no error */
export const swallowed = () => {}
export const late = (time: number) => async (route: Route) => {
  await sleep(time)
  await route.fallback()
}

/** Holds the requests that fit until the test lets them go */
export async function hold(page: Page, which: Which) {
  let letGo = () => {}
  const gate = new Promise<void>((resolve) => { letGo = resolve })
  const seen = await meddle(page, which, async (route) => {
    await gate
    await route.fallback()
  })
  return { seen, letGo }
}
