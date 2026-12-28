// How heavy is each page for a cheap, old phone on mobile data? (security-operations, design §17)
// A browser of 360 px with a processor that is four times slower and a slow connection opens every page of the three roles,
// once with an empty cache and once again. How to run it and to read the table: docs/deployment.md, "The weight of the pages"
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { availableParallelism, loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { createGunzip } from 'node:zlib'
import { chromium, type BrowserContext, type CDPSession, type Page } from '@playwright/test'
import { messages } from '@/lib/i18n'
import { PAGES, pathOf, type PageRow } from '../tests/e2e/pages'
import { migrate, refusedContent, refusedMeasureDatabase } from './measure-exam-data'
import { SeedError } from './dev-seed/tools'
import { isBuilt, startSite } from './measure-exam-site'
import { measuredAcademy, type Academy, type Login } from './measure-pages-data'
import { runScript } from './run-script'

// ---- The phone ----

/** Bytes in a second and the wait for each answer. `4g` is the 1.6 Mbps of the browser tests, `3g` the edge of a village */
const NETWORKS = {
  '4g': { latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 },
  '3g': { latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 },
}
const SLOWER_PROCESSOR = 4
const VIEWPORT = { width: 360, height: 640 }
/** A page that is not ready after this time is named, and the next one is opened */
const PAGE_LIMIT_MS = 90_000
const QUIET_MS = 1_000
/** So long it waits for the requests that follow a ready page, such as the next pages of a book */
const QUIET_LIMIT_MS = 30_000
/** A request of which the page hears nothing for so long has its end somewhere else (see sizeOf) */
const SILENT_MS = 5_000

type Who = 'visitor' | 'ADMIN' | 'TEACHER' | 'STUDENT' | 'examStudent'
type Visit = { who: Who; path: string; ready: string }

/** Who opens this page here. The reader is measured with a student, and the running exam with the student who is in it */
function visitsOf(row: PageRow, { staff, student, longExam }: Academy): Visit[] {
  if (row.folder === '') return [] // Only sends everybody to their main page
  const visit = (who: Who, ready = 'h1'): Visit =>
    ({ who, path: pathOf(row, who === 'ADMIN' || who === 'TEACHER' ? staff : student), ready })
  if (row.folder === 'exams/[id]/attempt') return [{ who: 'examStudent', path: `/exams/${longExam}/attempt`, ready: 'input[type=radio]' }]
  if (row.folder === 'books/[editionId]') return [visit('STUDENT', '[role=img] canvas')]
  if (row.folder === 'admin/books/files/[fileId]') return [visit('ADMIN', '[role=img] canvas')]
  if (row.allow === 'public') return [visit('visitor')]
  if (row.allow === 'any') return [visit('STUDENT')]
  return (Array.isArray(row.allow) ? row.allow : [row.allow]).map((who) => visit(who))
}

// ---- One page ----

type Kind = 'html' | 'js' | 'css' | 'font' | 'other'
type Load = {
  /** As sent: compressed, with the headers */
  bytes: Record<Kind, number>
  /** The JavaScript after unpacking: what the phone must read and run */
  jsUnpacked: number
  requests: number
  /** Until `data-loading` is gone and the sign of the page is visible, in ms. Null: not within the limit */
  usable: number | null
  longestTask: number
  /** The sum of what each task took over 50 ms: how long a tap would have waited */
  blocked: number
  shift: number
  /** The page data that Next.js adds at the end of the HTML for the Client Components, unpacked, and the whole HTML */
  flight: number
  htmlUnpacked: number
  /** Requests without an answer some time after the page was ready. Their bytes are not counted */
  unfinished: string[]
  endedAt: string
}
type Sent = { requestId: string; type?: string; request: { url: string; method: string }; redirectResponse?: { encodedDataLength: number } }

const KIND: Record<string, Kind> = { Document: 'html', Script: 'js', Stylesheet: 'css', Font: 'font' }
// The code of a browser worker is no "Script" for the browser
const kindOf = (type: string | undefined, url: string): Kind => (/\.m?js$/.test(new URL(url).pathname) ? 'js' : (KIND[type ?? ''] ?? 'other'))

/**
 * The browser tells the page nothing about the end of two kinds of requests: the code of a worker (the one of the PDF
 * reader is the largest file of the site) and a request that may outlive the page (`keepalive`, only its head counts).
 * So this asks for the file of the worker once more, as the browser did, and counts what comes
 */
function sizeOf(url: string): Promise<{ sent: number; unpacked: number }> {
  return new Promise((resolve) => {
    http.get(url, { headers: { 'accept-encoding': 'gzip, deflate', 'x-real-ip': '127.0.0.1' }, agent: false }, (response) => {
      let [sent, unpacked] = [response.rawHeaders.join('  ').length, 0]
      response.on('data', (part: Buffer) => (sent += part.length))
      const plain = response.headers['content-encoding'] === 'gzip' ? response.pipe(createGunzip()) : response
      plain.on('data', (part: Buffer) => (unpacked += part.length))
      plain.on('end', () => resolve({ sent, unpacked })).on('error', () => resolve({ sent, unpacked }))
    }).on('error', () => resolve({ sent: 0, unpacked: 0 }))
  })
}

type Seen = { usable: number; longestTask: number; blocked: number; shift: number }
type Watched = { measured: Seen }

/** Runs in the page before everything else. `selector`: the sign that the page can be used */
function watchPage(selector: string): void {
  const seen: Seen = { usable: 0, longestTask: 0, blocked: 0, shift: 0 }
  Object.assign(window, { measured: seen })
  new PerformanceObserver((list) => {
    for (const { duration } of list.getEntries()) {
      seen.longestTask = Math.max(seen.longestTask, duration)
      seen.blocked += Math.max(0, duration - 50)
    }
  }).observe({ type: 'longtask', buffered: true })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      if (!entry.hadRecentInput) seen.shift += entry.value
    }
  }).observe({ type: 'layout-shift', buffered: true })
  const watch = new MutationObserver(() => {
    if (document.documentElement.hasAttribute('data-loading')) return
    if (!document.querySelector(selector)?.checkVisibility()) return
    seen.usable = performance.now()
    watch.disconnect()
  })
  watch.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-loading'] })
}

async function load(page: Page, cdp: CDPSession, address: string, { path }: Visit, hasCache: boolean): Promise<Load> {
  const bytes: Record<Kind, number> = { html: 0, js: 0, css: 0, font: 0, other: 0 }
  const kinds = new Map<string, Kind>()
  const urls = new Map<string, string>()
  const open = new Set<string>()
  /** Has an answer, and the bytes of its head */
  const answered = new Map<string, number>()
  const heard = new Map<string, number>()
  let [requests, jsUnpacked, lastChange, documentId] = [0, 0, Date.now(), '']
  const listeners = {
    'Network.requestWillBeSent': ({ requestId, type, request, redirectResponse }: Sent) => {
      const kind = kindOf(type, request.url)
      if (redirectResponse) bytes[kind] += redirectResponse.encodedDataLength
      if (kind === 'html' && !documentId) documentId = requestId
      kinds.set(requestId, kind)
      urls.set(requestId, request.url)
      heard.set(requestId, Date.now())
      open.add(requestId)
      requests++
      lastChange = Date.now()
    },
    // From the memory of the browser: nothing was sent
    'Network.requestServedFromCache': ({ requestId }: { requestId: string }) => {
      if (open.delete(requestId)) requests--
    },
    'Network.responseReceived': ({ requestId, response }: { requestId: string; response: { encodedDataLength: number } }) => {
      answered.set(requestId, response.encodedDataLength)
      heard.set(requestId, Date.now())
    },
    'Network.dataReceived': ({ requestId, dataLength }: { requestId: string; dataLength: number }) => {
      if (open.has(requestId) && kinds.get(requestId) === 'js') jsUnpacked += dataLength
      heard.set(requestId, Date.now())
    },
    'Network.loadingFinished': ({ requestId, encodedDataLength }: { requestId: string; encodedDataLength: number }) => {
      if (open.delete(requestId)) bytes[kinds.get(requestId)!] += encodedDataLength
      lastChange = Date.now()
    },
    'Network.loadingFailed': ({ requestId }: { requestId: string }) => {
      open.delete(requestId)
      lastChange = Date.now()
    },
  }
  for (const [name, listener] of Object.entries(listeners)) cdp.on(name as 'Network.loadingFailed', listener as () => void)

  let usable: number | null = null
  try {
    // Before every page: the browser can give the next page a new process, which is fast again
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER_PROCESSOR })
    await page.goto(address + path, { waitUntil: 'commit', timeout: PAGE_LIMIT_MS })
    // A function, not a text: the Content-Security-Policy of the site refuses eval
    await page.waitForFunction(() => (window as unknown as Watched).measured.usable > 0, null, { timeout: PAGE_LIMIT_MS, polling: 200 })
    // What comes after it also counts: a font, the first question, a page of the book
    const from = Date.now()
    const waiting = () => [...open].some((id) => Date.now() - heard.get(id)! < SILENT_MS) || Date.now() - lastChange < QUIET_MS
    while (waiting() && Date.now() - from < QUIET_LIMIT_MS) await page.waitForTimeout(200)
    usable = await page.evaluate(() => (window as unknown as Watched).measured.usable)
    for (const id of open) {
      const [kind, url] = [kinds.get(id)!, urls.get(id)!]
      const isBuilt = new URL(url).pathname.startsWith('/_next/static/')
      if (!isBuilt && !answered.has(id)) continue
      open.delete(id)
      // A built file never changes, so the browser has kept it
      if (isBuilt && hasCache) requests--
      else if (isBuilt) {
        const { sent, unpacked } = await sizeOf(url)
        bytes[kind] += sent
        if (kind === 'js') jsUnpacked += unpacked
      } else bytes[kind] += answered.get(id)!
    }
  } catch {
    // Named under the table
  }
  for (const [name, listener] of Object.entries(listeners)) cdp.off(name as 'Network.loadingFailed', listener as () => void)
  const seen = await page.evaluate(() => (window as unknown as Watched).measured).catch(() => null)
  const html = documentId ? await cdp.send('Network.getResponseBody', { requestId: documentId }).then(({ body }) => body, () => '') : ''
  const flight = [...html.matchAll(/<script[^>]*>(self\.__next_f\.push\(.*?)<\/script>/gs)]
    .reduce((sum, [, script]) => sum + Buffer.byteLength(script), 0)
  return {
    bytes, jsUnpacked, requests, usable, flight, htmlUnpacked: Buffer.byteLength(html),
    unfinished: [...open].map((id) => new URL(urls.get(id)!).pathname),
    longestTask: seen?.longestTask ?? 0, blocked: seen?.blocked ?? 0, shift: seen?.shift ?? 0,
    endedAt: new URL(page.url()).pathname,
  }
}

// ---- All pages ----

type Row = Visit & { folder: string; first: Load; again: Load }

async function logIn(context: BrowserContext, address: string, { phoneNumber, idNumber }: Login): Promise<void> {
  const page = await context.newPage()
  await page.goto(`${address}/login`)
  await page.getByLabel(messages.fields.phoneNumber).fill(phoneNumber)
  await page.getByLabel(messages.fields.idNumber).fill(idNumber)
  await page.getByRole('button', { name: messages.login.submit }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'))
  await page.close()
}

async function measureAll(address: string, academy: Academy, network: keyof typeof NETWORKS, only: string): Promise<Row[]> {
  const visits = PAGES.flatMap((row) => visitsOf(row, academy).map((visit) => ({ ...visit, folder: row.folder })))
    .filter(({ folder }) => only.split(',').some((text) => folder.includes(text)))
  const rows: Row[] = []
  const browser = await chromium.launch()
  try {
    for (const who of ['visitor', 'STUDENT', 'examStudent', 'TEACHER', 'ADMIN'] as const) {
      const mine = visits.filter((visit) => visit.who === who)
      if (mine.length === 0) continue
      // What the proxy of the host would send
      const context = await browser.newContext({ viewport: VIEWPORT, extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } })
      if (who !== 'visitor') await logIn(context, address, academy.logins[who])
      for (const visit of mine) {
        const page = await context.newPage()
        await page.addInitScript(watchPage, visit.ready)
        const cdp = await context.newCDPSession(page)
        await cdp.send('Network.enable')
        await cdp.send('Network.clearBrowserCache')
        await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NETWORKS[network] })
        const first = await load(page, cdp, address, visit, false)
        const again = await load(page, cdp, address, visit, true)
        rows.push({ ...visit, first, again })
        await page.close()
        process.stdout.write(`\r      ${rows.length} of ${visits.length} pages`)
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }
  process.stdout.write('\n')
  return rows
}

// ---- The table ----

const kb = (bytes: number) => (bytes / 1000).toFixed(bytes < 9950 ? 1 : 0)
const seconds = (ms: number | null) => (ms === null ? 'never' : (ms / 1000).toFixed(1))
export const total = ({ bytes }: Load) => Object.values(bytes).reduce((sum, value) => sum + value, 0)
const WHO: Record<Who, string> = { visitor: 'visitor', ADMIN: 'admin', TEACHER: 'teacher', STUDENT: 'student', examStudent: 'student' }

function printTable(rows: Row[]): void {
  const head = [
    'page', 'who', 'HTML', 'JS', 'unpacked', 'CSS', 'fonts', 'other', 'all', 'requests', 'usable', 'longest', 'blocked', 'shift',
    '| again', 'requests', 'usable',
  ]
  const lines = [...rows].sort((a, b) => total(b.first) - total(a.first)).map(({ folder, who, path, first, again }) => [
    `/${folder}${first.endedAt === path.split('?')[0] ? '' : ` → ${first.endedAt}`}`, WHO[who],
    kb(first.bytes.html), kb(first.bytes.js), kb(first.jsUnpacked), kb(first.bytes.css), kb(first.bytes.font), kb(first.bytes.other),
    kb(total(first)), String(first.requests), seconds(first.usable), `${Math.round(first.longestTask)}`, `${Math.round(first.blocked)}`,
    first.shift.toFixed(3), `| ${kb(total(again))}`, String(again.requests), seconds(again.usable),
  ])
  const widths = head.map((title, i) => Math.max(title.length, ...lines.map((line) => line[i].length)))
  for (const line of [head, ...lines]) {
    console.log(line.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join('  '))
  }
  console.log('\nkB as sent (compressed, with headers), "unpacked": the JavaScript that the phone reads. "usable": seconds until the')
  console.log('buttons work and the title, the first question or the page of the book is shown. "longest" and "blocked": ms of the')
  console.log('longest task, and of all tasks beyond their first 50 ms. "shift": how much the page jumped (0 is best, 0.1 is the limit).')
}

// ---- The command ----

const USAGE = `Usage: npm run measure:pages -- [--network=4g] [--only=text] [--port=0] [--json=file]
  --network  4g: 1.6 Mbps, an answer after 150 ms. 3g: 0.4 Mbps, an answer after 400 ms
  --only     only the pages with one of these texts in the folder of their page.tsx, for example student/,login
  --port     the port of the site of this run. Without it a free one
  --json     also writes every number into this file, to compare two runs`

function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        network: { type: 'string', default: '4g' }, only: { type: 'string', default: '' },
        port: { type: 'string', default: '0' }, json: { type: 'string', default: '' },
      },
    })
    const port = Number(values.port)
    if (!(values.network in NETWORKS) || !Number.isInteger(port) || port < 0 || port > 65535) return null
    return { ...values, network: values.network as keyof typeof NETWORKS, port }
  } catch {
    return null
  }
}

async function runAll({ network, only, port, json }: NonNullable<ReturnType<typeof readOptions>>, address: string, secret: string): Promise<string | void> {
  const notEmpty = await refusedContent()
  if (notEmpty) return notEmpty
  console.log('Making an academy with made-up people…')
  const log = console.log
  console.log = () => {} // The seed prints its accounts
  const academy = await measuredAcademy(new Date()).catch((error) => (error instanceof SeedError ? error.message : Promise.reject(error)))
    .finally(() => (console.log = log))
  if (typeof academy === 'string') return `The academy could not be made: ${academy}`
  console.log(`      ${Object.entries(academy.rows).map(([name, count]) => `${count} ${name}`).join(', ')}`)
  const [cores, busy] = [availableParallelism(), loadavg()[0]]
  console.log(`      ${cores} cores, load ${busy.toFixed(1)}. Processor ${SLOWER_PROCESSOR} times slower, network ${network}, ${VIEWPORT.width} px`)
  if (busy > cores / 2) console.log('      NOTE: the computer was busy before the start, so the times can be too long. The kB are right.')

  const site = await startSite(address, secret, process.env.STORAGE_LOCAL_DIR!, port)
  // What it says at the start and with the first request
  await fetch(`${site.address.origin}/api/health`).catch(() => {})
  await sleep(2000)
  site.newLines()
  try {
    const rows = await measureAll(site.address.origin, academy, network, only)
    console.log('')
    printTable(rows)
    if (json) writeFileSync(json, JSON.stringify(rows, null, 1))
    const unfinished = [...new Set(rows.flatMap(({ path, first, again }) => [...first.unfinished, ...again.unfinished].map((open) => `${path}: ${open}`)))]
    if (unfinished.length > 0) console.log(`\nStill loading ${QUIET_LIMIT_MS / 1000} seconds after the page was ready, and not counted:\n${unfinished.join('\n')}`)
    const problems = site.newLines().filter((line) => !line.startsWith('✓'))
    if (problems.length > 0) console.log(`\nThe site wrote ${problems.length} lines into its log during the run. The first:\n${problems[0]}`)
    const never = rows.filter(({ first, again }) => first.usable === null || again.usable === null).map(({ path }) => path)
    if (never.length > 0) return `Not measured, because the page was not ready within ${PAGE_LIMIT_MS / 1000} seconds: ${never.join(', ')}`
  } finally {
    await site.stop()
  }
}

if (import.meta.main) {
  process.noDeprecation = true
  const options = readOptions()
  const address = process.env.MEASURE_DATABASE_URL
  const refused = !options ? USAGE : !isBuilt() ? 'Build the site first: npm run build' : refusedMeasureDatabase(address)
  if (refused) {
    console.error(refused)
    process.exitCode = 1
  } else {
    // Never the values of the real site: this command does not read .env, and the secret is only for this run
    const secret = randomBytes(32).toString('hex')
    const storage = mkdtempSync(join(tmpdir(), 'measure-pages-'))
    Object.assign(process.env, {
      DATABASE_URL: address, HMAC_SECRET: secret, HMAC_SECRET_EXTRA: '', NODE_ENV: 'development',
      STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: storage,
    })
    await runScript(async () => {
      migrate(address!)
      return runAll(options!, address!, secret)
    })
    rmSync(storage, { recursive: true, force: true })
  }
}
