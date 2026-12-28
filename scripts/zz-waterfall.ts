// lane/page-weight: when each file of one page ends, on a slow phone. Copied into scripts/ to run
import { chromium } from '@playwright/test'
const [path, net = '3g', runs = '3'] = process.argv.slice(2)
const NET = { '4g': { latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 }, '3g': { latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 } }[net]!
const browser = await chromium.launch()
const out: Record<string, number[]> = {}
for (let run = 0; run < Number(runs); run++) {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NET })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.addInitScript(() => {
    const w = window as unknown as { usable: number }
    new MutationObserver(() => { if (!w.usable && !document.documentElement.hasAttribute('data-loading')) w.usable = performance.now() })
      .observe(document, { subtree: true, attributes: true, attributeFilter: ['data-loading'] })
  })
  await page.goto(`http://127.0.0.1:3251${path}`, { waitUntil: 'commit' })
  await page.waitForFunction(() => (window as unknown as { usable: number }).usable > 0, null, { timeout: 120_000, polling: 200 })
  await page.waitForTimeout(4000)
  const seen = await page.evaluate(() => {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    const end = (test: (name: string) => boolean) => Math.max(0, ...entries.filter((e) => test(e.name)).map((e) => e.responseEnd))
    const paint = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')?.startTime ?? 0
    return { css: end((n) => n.endsWith('.css')), paint, fonts: end((n) => n.endsWith('.woff2')), scripts: end((n) => n.endsWith('.js')), usable: (window as unknown as { usable: number }).usable }
  })
  for (const [name, value] of Object.entries(seen)) (out[name] ??= []).push(Math.round(value))
  await context.close()
}
await browser.close()
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
console.log(path, net, Object.entries(out).map(([name, list]) => `${name} ${middle(list)} (${list.join(' ')})`).join(' | '))
