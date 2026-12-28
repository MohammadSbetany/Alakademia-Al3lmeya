// A reader of the guides: knows only the words of the guide, on a phone of 360 px
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Locator, type Page } from '@playwright/test'

export const BASE = `http://localhost:${process.env.GW_PORT || 3250}`
const HERE = import.meta.dirname
export const SHOTS = '/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya/samples/look-shots/guide-walk'
const TMP_SHOTS = join(HERE, 'shots')

export const PEOPLE = {
  admin: { fullName: 'سليمان الخطيب', phone: '0599111201', id: '731112013' },
  teacher: { fullName: 'يوسف النجار', phone: '0599111202', id: '731112021' },
  student: { fullName: 'أنس قاسم', phone: '0599111203', id: '731112039' },
  student2: { fullName: 'مريم عودة', phone: '0599111204', id: '731112047' },
  student3: { fullName: 'خالد سلامة', phone: '0599111205', id: '731112054' },
  student5: { fullName: 'هدى ناصر', phone: '0599111277', id: '731112070' },
  student4: { fullName: 'سارة حمدان', phone: '0599111206', id: '731112062' },
} as const
export type Who = keyof typeof PEOPLE

export class Reader {
  page: Page
  who: Who
  constructor(page: Page, who: Who) {
    this.page = page
    this.who = who
  }
  main = () => this.page.getByRole('main')

  async goto(path: string) {
    await this.page.goto(BASE + path)
    await this.page.waitForLoadState('networkidle').catch(() => {})
  }

  /** The words of the page, as a person reads them */
  async dump(label = '', max = 800) {
    await this.page.waitForLoadState('networkidle').catch(() => {})
    await this.page.waitForTimeout(300)
    const h1 = await this.page.getByRole('heading', { level: 1 }).first().innerText().catch(() => '(no h1)')
    const text = (await this.main().first().innerText().catch(async () => this.page.locator('body').innerText())).replace(/\n{2,}/g, '\n')
    console.log(`\n=== ${label} | ${new URL(this.page.url()).pathname}${new URL(this.page.url()).search} | h1: ${h1}`)
    console.log(text.length > max ? `${text.slice(0, max)}\n…(${text.length} chars)` : text)
    const dialog = this.page.getByRole('dialog')
    if (await dialog.isVisible().catch(() => false)) console.log(`--- dialog:\n${await dialog.innerText()}`)
  }

  /** Names of what can be clicked or filled */
  async controls(scope: Locator = this.page.locator('body')) {
    const names = await scope.locator('a, button, input, select, textarea, summary').evaluateAll((all) =>
      all
        .filter((one) => (one as HTMLElement).offsetParent !== null || one.tagName === 'SUMMARY')
        .map((one) => {
          const el = one as HTMLInputElement
          const label = el.getAttribute('aria-label') || (el.labels && [...el.labels].map((l) => l.innerText).join(' ')) || el.innerText || el.getAttribute('placeholder') || ''
          const kind = el.tagName === 'INPUT' ? `input:${el.type}` : el.tagName.toLowerCase()
          return `${kind}[${label.replace(/\s+/g, ' ').trim()}]${el.disabled ? ' (disabled)' : ''}`
        })
    )
    console.log(`--- controls: ${names.join(' | ')}`)
  }

  private async found(name: string, roles: ('link' | 'button' | 'radio' | 'checkbox' | 'tab' | 'option')[]) {
    for (const scope of [this.page.getByRole('dialog'), this.main(), this.page.locator('body')]) {
      for (const role of roles) {
        const all = scope.getByRole(role, { name, exact: true })
        const count = await all.count()
        for (let i = 0; i < count; i++) if (await all.nth(i).isVisible()) return { one: all.nth(i), count, role }
      }
    }
    // A card with a count under its name: «إصدار العلامات · مقررات جاهزة للإصدار: 0»
    for (const role of roles) {
      const all = this.page.getByRole(role, { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })
      const count = await all.count()
      for (let i = 0; i < count; i++) if (await all.nth(i).isVisible()) { console.log(`   (note: «${name}» is the start of «${(await all.nth(i).innerText()).replace(/\s+/g, ' ')}»)`); return { one: all.nth(i), count, role } }
    }
    // A summary of <details> has no button role
    const summary = this.page.locator('summary').filter({ hasText: name })
    if ((await summary.count()) > 0 && (await summary.first().isVisible())) return { one: summary.first(), count: await summary.count(), role: 'summary' }
    return null
  }

  /** Presses what the guide names, with exactly this name */
  async click(name: string, { nth = 0 }: { nth?: number } = {}) {
    await this.page.waitForLoadState('networkidle').catch(() => {})
    let hit = await this.found(name, ['button', 'link', 'tab'])
    for (let i = 0; !hit && i < 8; i++) {
      await this.page.waitForTimeout(500)
      hit = await this.found(name, ['button', 'link', 'tab'])
    }
    if (!hit) {
      // What a reader would see instead
      const near = await this.page.locator('a, button, summary').evaluateAll(
        (all, word) => all.filter((one) => (one as HTMLElement).offsetParent !== null).map((one) => (one.getAttribute('aria-label') || (one as HTMLElement).innerText).replace(/\s+/g, ' ').trim()).filter((text) => word.split(' ').some((part) => part.length > 2 && text.includes(part))),
        name
      )
      throw new Error(`NOT FOUND «${name}» on ${new URL(this.page.url()).pathname}. Near: ${JSON.stringify(near)}`)
    }
    if (hit.count > 1) console.log(`   (note: ${hit.count} × «${name}» as ${hit.role}; pressing number ${nth + 1})`)
    let target = hit.one
    if (nth > 0) {
      const scope = (await this.page.getByRole('dialog').isVisible().catch(() => false)) ? this.page.getByRole('dialog') : this.main()
      target = scope.getByRole(hit.role as 'button', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).nth(nth)
    }
    await target.scrollIntoViewIfNeeded()
    const href = hit.role === 'link' ? await target.getAttribute('href') : null
    await target.click()
    if (href && !href.startsWith('http') && !href.startsWith('#')) {
      const want = new URL(href, this.page.url())
      await this.page.waitForURL((url) => url.pathname === want.pathname, { timeout: 15_000 }).catch(() => console.log(`   (the address did not become ${want.pathname})`))
    }
    await this.page.waitForLoadState('networkidle').catch(() => {})
    await this.page.waitForTimeout(400)
    console.log(`✓ click «${name}» (${hit.role}) → ${new URL(this.page.url()).pathname}`)
  }

  async field(label: string, scope: Locator | Page = this.page) {
    // The page adds «(مطلوب)» or «(اختياري)» to a name: a reader still knows the field
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const all = scope.getByLabel(new RegExp(`^${escaped}(\\s*\\([^)]*\\))?$`))
    let count = await all.count()
    for (let i = 0; count === 0 && i < 10; i++) {
      await this.page.waitForTimeout(500)
      count = await all.count()
    }
    if (count === 0) {
      const labels = await this.page.locator('label, legend').evaluateAll((every) => every.filter((one) => (one as HTMLElement).offsetParent !== null).map((one) => (one as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))
      throw new Error(`NO FIELD «${label}» on ${new URL(this.page.url()).pathname}. Labels: ${JSON.stringify(labels)}`)
    }
    if (count > 1) console.log(`   (note: ${count} fields «${label}»)`)
    return all
  }

  async fill(label: string, value: string, { nth = 0, scope }: { nth?: number; scope?: Locator } = {}) {
    const one = (await this.field(label, scope)).nth(nth)
    await one.fill(value)
    console.log(`✓ fill «${label}» = ${value}`)
  }

  async select(label: string, option: string | RegExp, { nth = 0, scope }: { nth?: number; scope?: Locator } = {}) {
    const one = (await this.field(label, scope)).nth(nth)
    const options = await one.locator('option').allInnerTexts()
    const chosen = options.find((text) => (typeof option === 'string' ? text.trim() === option || text.includes(option) : option.test(text)))
    if (!chosen) throw new Error(`NO OPTION ${option} in «${label}». Options: ${JSON.stringify(options)}`)
    await one.selectOption({ label: chosen })
    console.log(`✓ select «${label}» = ${chosen}`)
  }

  async check(name: string | RegExp, { nth = 0, scope = this.page as Page | Locator }: { nth?: number; scope?: Page | Locator } = {}) {
    for (const role of ['radio', 'checkbox'] as const) {
      const all = scope.getByRole(role, { name, exact: typeof name === 'string' })
      if ((await all.count()) > nth) {
        await all.nth(nth).check()
        console.log(`✓ check ${role} «${name}»${(await all.count()) > 1 ? ` (${await all.count()} of them)` : ''}`)
        return
      }
    }
    const boxes = await this.page.locator('input[type=radio], input[type=checkbox]').evaluateAll((all) => all.map((one) => { const el = one as HTMLInputElement; return el.getAttribute('aria-label') || [...(el.labels ?? [])].map((l) => l.innerText).join(' ') }))
    throw new Error(`NO CHOICE «${name}». Choices: ${JSON.stringify(boxes)}`)
  }

  /** Is this text on the page now? */
  async see(text: string | RegExp, quiet = false) {
    await this.page.waitForLoadState('networkidle').catch(() => {})
    const one = this.page.getByText(text, { exact: typeof text === 'string' }).first()
    const loose = this.page.getByText(text).first()
    for (let i = 0; i < 6; i++) {
      if (await one.isVisible().catch(() => false)) { if (!quiet) console.log(`✓ sees «${text}»`); return true }
      if (await loose.isVisible().catch(() => false)) { if (!quiet) console.log(`✓ sees «${text}» (inside a longer text: ${(await loose.innerText()).slice(0, 120).replace(/\n/g, ' ')})`); return true }
      await this.page.waitForTimeout(400)
    }
    console.log(`✗ DOES NOT SEE «${text}» on ${new URL(this.page.url()).pathname}`)
    return false
  }

  /** A picture for the report (kept) or only to look at now */
  async shot(name: string, { keep = false, full = true }: { keep?: boolean; full?: boolean } = {}) {
    const folder = keep ? SHOTS : TMP_SHOTS
    mkdirSync(folder, { recursive: true })
    const path = join(folder, `${name}.png`)
    await this.page.screenshot({ path, fullPage: full })
    console.log(`   shot: ${path}`)
  }

  async login() {
    const person = PEOPLE[this.who]
    await this.goto('/login')
    await this.fill('رقم الهاتف', person.phone)
    await this.fill('رقم الهوية', person.id)
    await this.click('تسجيل الدخول')
    await this.page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 })
  }
}

/** One visit of one person. The login is kept between the visits, as on a phone */
export async function visit(who: Who, what: (reader: Reader) => Promise<void>, { fresh = false, width = 360 }: { fresh?: boolean; width?: number } = {}) {
  const stateFile = join(HERE, `state-${who}.json`)
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width, height: 740 },
    locale: 'ar',
    timezoneId: 'Asia/Hebron',
    extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' },
    ...(existsSync(stateFile) && !fresh ? { storageState: stateFile } : {}),
  })
  context.setDefaultTimeout(8000)
  context.on('weberror', (error) => console.log(`!! page error: ${error.error().message}`))
  context.on('response', (response) => {
    if (response.status() >= 500 || response.status() === 429) console.log(`!! ${response.status()} ${response.url()}`)
  })
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') console.log(`!! console: ${message.text().slice(0, 200)}`)
  })
  const reader = new Reader(page, who)
  try {
    if (!existsSync(stateFile) || fresh) await reader.login()
    else {
      await reader.goto('/')
      if (new URL(page.url()).pathname.startsWith('/login')) { console.log('   (login again)'); await reader.login() }
    }
    await what(reader)
  } catch (error) {
    console.log(`\n✗✗ STOPPED: ${(error as Error).message.split('\n').slice(0, 6).join('\n')}`)
    await reader.dump('where it stopped', 700).catch(() => {})
    await reader.shot(`stopped-${who}`).catch(() => {})
    process.exitCode = 1
  } finally {
    await context.storageState({ path: stateFile }).catch(() => {})
    await browser.close()
  }
}
