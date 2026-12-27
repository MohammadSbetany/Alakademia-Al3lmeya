import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, expect, it } from 'vitest'
import { messages } from '@/lib/i18n'
import { NEXT, root, startBuiltServer } from './setup/built-server'
import { createUser, newPerson } from './setup/people'

// Builds two versions of the site, so it takes about a minute. In .next, so that Git and the other tests do not see the copy.
// It has no package-lock.json: Next.js then finds the packages in the project around it
const folder = join(root, '.next/two-versions')
const KEY = randomBytes(32).toString('base64')
const MINUTES = 60_000
let server: Awaited<ReturnType<typeof startBuiltServer>> | undefined
let browser: Browser | undefined

afterAll(async () => {
  await browser?.close()
  await server?.stop()
  rmSync(folder, { recursive: true, force: true })
})

const version = (name: string) => ({ NEXT_DEPLOYMENT_ID: name, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: KEY, NEXT_TELEMETRY_DISABLED: '1' })
const build = (name: string) =>
  promisify(execFile)(process.execPath, [NEXT, 'build'], { cwd: folder, env: { ...process.env, NODE_ENV: 'production', ...version(name) } })

async function fill(page: Page, { phoneNumber, idNumber }: { phoneNumber: string; idNumber: string }) {
  await page.locator('input[name=phoneNumber]').fill(phoneNumber)
  await page.locator('input[name=idNumber]').fill(idNumber)
}
const send = (page: Page) => page.locator('form button[type=submit]').click()
/** In the addresses of the scripts */
const versionOf = async (page: Page) => (await page.locator('script[src*="?dpl="]').first().getAttribute('src'))?.split('?dpl=')[1]

it('a form and a page that were open before a new version go on working (8.4)', async () => {
  rmSync(folder, { recursive: true, force: true })
  for (const name of ['src', 'public', 'next.config.ts', 'postcss.config.mjs', 'tsconfig.json', 'package.json']) {
    cpSync(join(root, name), join(folder, name), { recursive: true })
  }
  await build('one')
  server = await startBuiltServer(version('one'), { cwd: folder })
  const { url } = server
  const [first, second] = [newPerson(), newPerson()]
  for (const person of [first, second]) await createUser(person)

  browser = await chromium.launch()
  const open = async () => (await browser!.newContext({ extraHTTPHeaders: { 'x-real-ip': first.ipAddress } })).newPage()
  const [form, page] = [await open(), await open()]
  await form.goto(`${url}/login`)
  await fill(form, first)
  await page.goto(`${url}/login`)
  await fill(page, second)
  await send(page)
  await page.waitForURL('**/student/dashboard')
  await page.waitForLoadState('networkidle') // The pages of its links are loaded in advance, from the old version
  expect([await versionOf(form), await versionOf(page)]).toEqual(['one', 'one'])

  await server.stop()
  const texts = join(folder, 'src/lib/i18n/messages/ar.ts')
  const [old, changed] = [`title: '${messages.login.title}'`, `title: '${messages.login.title} الجديد'`]
  expect(readFileSync(texts, 'utf8')).toContain(old)
  writeFileSync(texts, readFileSync(texts, 'utf8').replaceAll(old, changed))
  await build('two')
  server = await startBuiltServer(version('two'), { cwd: folder, port: Number(new URL(url).port) })
  expect(await (await fetch(`${url}/login`)).text()).toContain(`${messages.login.title} الجديد`)

  // The old form: its action has the same name in the new version
  await send(form)
  await form.waitForURL('**/student/dashboard')

  // The old page: the next link loads the new version, with one full load
  let loads = 0
  page.on('request', (request) => { if (request.isNavigationRequest()) loads++ })
  await page.locator('a[href="/student/exams"]').first().click()
  await page.waitForURL('**/student/exams')
  await expect.poll(() => versionOf(page)).toBe('two')
  expect(await page.locator('h1').first().innerText()).not.toBe('')
  expect(loads).toBe(1)
}, 5 * MINUTES)
