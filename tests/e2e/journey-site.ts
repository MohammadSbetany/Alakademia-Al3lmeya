import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PrismaPg } from '@prisma/adapter-pg'
import { expect, type Browser, type BrowserContext, type Page, type Request } from '@playwright/test'
import { PrismaClient } from '../../src/generated/prisma/client'
import { dropDatabase, recreateDatabase } from '../integration/setup/test-db'
import { logIn, type Account } from './accounts'
import { e2eDatabase, e2eEnv, PORT } from './env'
import { expectNoSidewaysScroll } from './lecture-checks'

/**
 * The site of the full journeys (journey-*.spec.ts): the same build as in the other tests, but a server and a database of its
 * own. It starts as on the first day, with one admin and nothing else. So a journey may use the academic year of today,
 * which the seed has already, and may let time pass without moving the data of other tests.
 */
const JOURNEY_PORT = PORT + 3000
export const JOURNEY_URL = `http://localhost:${JOURNEY_PORT}`

const databaseUrl = `${e2eDatabase().url}_journey`
const environment = (): NodeJS.ProcessEnv => ({
  ...process.env,
  ...e2eEnv(),
  DATABASE_URL: databaseUrl,
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_DIR: `${e2eEnv().STORAGE_LOCAL_DIR}_journey`,
  CHECKPOINT_DISABLE: '1',
  NEXT_TELEMETRY_DISABLED: '1',
})

let server: ChildProcess | undefined
let output = ''

export async function openSite(admin: Account) {
  const env = environment()
  await recreateDatabase(databaseUrl, undefined, { force: true })
  rmSync(env.STORAGE_LOCAL_DIR!, { recursive: true, force: true })
  const run = (...args: string[]) => promisify(execFile)(process.execPath, args, { env })
  await run('node_modules/prisma/build/index.js', 'migrate', 'deploy')
  // The first admin has no page: the command of the deployment guide
  await run(
    '--import', './scripts/register-ts.mjs', 'scripts/create-admin.ts',
    `--database=${new URL(databaseUrl).pathname.slice(1)}`, `--name=${admin.fullName}`, `--phone=${admin.phoneNumber}`, `--id=${admin.idNumber}`
  )
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--port', String(JOURNEY_PORT)], { env, stdio: 'pipe' })
  for (const stream of [server.stdout, server.stderr]) stream!.on('data', (chunk: Buffer) => { output += chunk })
  await expect.poll(() => fetch(`${JOURNEY_URL}/login`).then((r) => r.status, () => 0), { timeout: 60_000 }).toBe(200)
}

export async function closeSite() {
  const running = server
  server = undefined
  // The site writes a line for each error that a person got without a reason
  if (process.env.JOURNEY_SHOTS) console.log(output)
  if (running && running.exitCode === null) {
    const closed = new Promise((resolve) => running.once('close', resolve))
    running.kill()
    await closed
  }
  await dropDatabase(databaseUrl)
  rmSync(environment().STORAGE_LOCAL_DIR!, { recursive: true, force: true })
}

/**
 * The only thing that a journey changes without a page: the clock. A real person would simply wait `days` days. The clock of the
 * server cannot be moved, so everything that is saved moves back instead, every date of every table alike, and nothing
 * else changes. Logins get older too, so everybody logs in again.
 */
export async function timePasses(days: number) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, options: '-c TimeZone=UTC' }) })
  try {
    const columns = await db.$queryRaw<{ table: string; column: string }[]>`
      SELECT c.table_name AS "table", c.column_name AS "column"
      FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.table_name <> '_prisma_migrations'
        AND c.data_type IN ('date', 'timestamp with time zone')`
    const tables = Map.groupBy(columns, (row) => row.table)
    // First far away and then back: the lectures of every Sunday, or two years, would meet each other on the way
    const FAR = 365_000
    const move = (table: string, by: number) =>
      `UPDATE "${table}" SET ${tables.get(table)!.map(({ column }) => `"${column}" = "${column}" + interval '${by} days'`).join(', ')}`
    const all = [...tables.keys()]
    // The rules that protect the history from the site
    const rules = (state: 'DISABLE' | 'ENABLE') => all.map((table) => `ALTER TABLE "${table}" ${state} TRIGGER USER`)
    // One block, so all or nothing. As 200 statements one after the other it took longer than a transaction may on a busy computer
    const statements = [
      ...rules('DISABLE'),
      ...all.flatMap((table) => [move(table, FAR), move(table, -FAR - days)]),
      'SET CONSTRAINTS ALL IMMEDIATE',
      ...rules('ENABLE'),
    ]
    await db.$executeRawUnsafe(`DO $move$ BEGIN ${statements.join('; ')}; END $move$`)
  } finally {
    await db.$disconnect()
  }
}

// ---- What every visit checks ----

const SHOTS = process.env.JOURNEY_SHOTS
let shot = 0

/** The words of the pages that are not Arabic, on purpose: "استيراد من Word", and the file types */
const LATIN = /\b(?:Word|PDF|docx|pdf)\b/g

/** What a person sees now: nothing sticks out of the screen, no year or number is torn over two lines, and no English word */
export async function look(page: Page, name = '') {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${String(++shot).padStart(3, '0')}-${name}.png`), fullPage: true })
  }
  await expectNoSidewaysScroll(page)
  const torn = await page.locator('bdi[dir="ltr"]').evaluateAll((all) =>
    all.filter((one) => new Set([...one.getClientRects()].map(({ top }) => Math.round(top))).size > 1).map((one) => one.textContent)
  )
  expect(torn, `over two lines on ${page.url()}`).toEqual([])
  // Without a letter the browser reads it from the left, and "5، 6" becomes "6، 5"
  const reversed = await page.locator('bdi:not([dir])').evaluateAll((all) => all.map((one) => one.textContent).filter((text) => /^[\d\s]+،[\d\s،]+$/.test(text)))
  expect(reversed, `a list in the wrong order on ${page.url()}`).toEqual([])
  const text = (await page.locator('body').innerText()).replace(LATIN, '')
  expect(text.match(/[A-Za-z]{2,}/g) ?? [], `English on ${page.url()}`).toEqual([])
}

const counts = new WeakMap<BrowserContext, { window: number; ten: number; minute: number; sixty: number }>()
const TEN_SECONDS = 10_000

const isPrefetch = (request: Request) => 'next-router-prefetch' in request.headers()

/** Counts what the site counts for one login (src/proxy.ts) */
function count(context: BrowserContext) {
  const now = Date.now()
  const seen = counts.get(context) ?? { window: 0, ten: 0, minute: 0, sixty: 0 }
  counts.set(context, seen)
  if (seen.window !== Math.floor(now / TEN_SECONDS)) Object.assign(seen, { window: Math.floor(now / TEN_SECONDS), ten: 0 })
  if (seen.minute !== Math.floor(now / 60_000)) Object.assign(seen, { minute: Math.floor(now / 60_000), sixty: 0 })
  return seen
}

/** A test clicks faster than a person, and would meet the request limit. So it rests before that, as a person reads */
export async function rest(page: Page) {
  const seen = count(page.context())
  if (seen.sixty > 300) await page.waitForTimeout(60_000 - (Date.now() % 60_000) + 50)
  else if (seen.ten > 60) await page.waitForTimeout(TEN_SECONDS - (Date.now() % TEN_SECONDS) + 50)
}

/** Somebody opens the site on an own device, does something and leaves. Nothing on the way may break */
export async function visit<T>(browser: Browser, who: Account, what: (page: Page) => Promise<T>): Promise<T> {
  const context = await browser.newContext()
  const problems: string[] = []
  context.on('weberror', (error) => problems.push(`${error.page()?.url()}: ${error.error().message}`))
  context.on('request', (request) => {
    if (/\/(_next\/static|fonts|images|pdfjs)\//.test(request.url()) || isPrefetch(request)) return
    const seen = count(context)
    seen.ten++
    seen.sixty++
  })
  context.on('response', (response) => {
    // A link that is not loaded in advance is loaded at the click, so nobody notices
    if (response.status() >= 500 || (response.status() === 429 && !isPrefetch(response.request()))) problems.push(`${response.status()} ${response.url()}`)
  })
  try {
    const page = await context.newPage()
    await logIn(page, who)
    const result = await what(page)
    expect(problems, 'errors on the way').toEqual([])
    return result
  } finally {
    await context.close()
  }
}

/**
 * Asks for these pages again, as a page and as an answer of the router, and reads everything that is sent: none of `words` may be
 * in it, also not in a part that the page does not show
 */
export async function neverSends(page: Page, paths: string[], words: string[]) {
  for (const path of paths) {
    for (const headers of [{}, { RSC: '1' }] as Record<string, string>[]) {
      await rest(page)
      const response = await page.request.get(path, { headers })
      expect(response.ok(), path).toBe(true)
      const body = await response.text()
      expect(words.filter((word) => body.includes(word)), `sent by ${path}`).toEqual([])
    }
  }
}
