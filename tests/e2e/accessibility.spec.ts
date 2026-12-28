import { expect, webkit, type Page, type TestInfo } from '@playwright/test'
import { fillText } from '../../src/lib/i18n/warnings'
import { ADMIN, logIn, messages, STUDENT, submitLogin, WRONG_ID } from './accounts'
import {
  currentYear, db, insertAccount, insertClass, insertCourse, insertListStudents, insertMember, insertStructureClass, newPerson, projectNumber,
} from './db'
import { expectNoSidewaysScroll, pressTab, ready, streamed } from './lecture-checks'
import { destination, PAGES, pathOf, USERS, type Ids, type Who } from './pages'
import { test } from './test'

let ids: Ids
let other: ReturnType<typeof newPerson>

test.beforeAll(async ({}, testInfo) => {
  other = newPerson(testInfo, 3, testInfo.workerIndex, 'TEACHER')
  ids = { account: await insertAccount(other, 'TEACHER'), ...(await insertClass(testInfo, 3)) }
})

test.afterAll(() => db.$disconnect())

/** WCAG AA of every text on the page: 4.5:1, and 3:1 for large text */
function lowContrast(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const rgba = (color: string) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
      return [...canvas.getImageData(0, 0, 1, 1).data]
    }
    const luminance = ([r, g, b]: number[]) => {
      const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      return 0.2126 * x + 0.7152 * y + 0.0722 * z
    }
    const background = (element: Element | null): number[] => {
      if (!element) return [255, 255, 255, 255]
      const color = rgba(getComputedStyle(element).backgroundColor)
      return color[3] === 255 ? color : background(element.parentElement)
    }

    const found: string[] = []
    let checked = 0
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      const field = element.matches('input:not([type=checkbox], [type=hidden]), select, textarea')
      const text = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim())
      if (!(field || text) || element.closest('option, script, style, .sr-only, next-route-announcer')) continue
      if (!element.checkVisibility({ visibilityProperty: true })) continue
      const style = getComputedStyle(element)
      const [a, b] = [luminance(rgba(style.color)), luminance(background(element))].sort((x, y) => y - x)
      const ratio = (a + 0.05) / (b + 0.05)
      const size = parseFloat(style.fontSize)
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
      checked++
      if (ratio < (large ? 3 : 4.5)) found.push(`${ratio.toFixed(2)}: ${element.textContent?.trim() || element.tagName}`)
    }
    return checked ? found : ['no text was checked']
  })
}

/** Everything that can be pressed or typed in must be at least 44×44 px */
function smallTargets(page: Page) {
  return page.evaluate(() => {
    const found: string[] = []
    for (const element of document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary')) {
      if (!element.checkVisibility({ visibilityProperty: true }) || element.matches('[type=hidden]')) continue
      // A checkbox is pressed with its whole label
      const target = element.matches('[type=checkbox], [type=radio]') ? (element.closest('label') ?? element) : element
      const { width, height } = target.getBoundingClientRect()
      if (width < 43.5 || height < 43.5) {
        found.push(`${Math.round(width)}×${Math.round(height)}: ${element.outerHTML.slice(0, 120)}`)
      }
    }
    return found
  })
}

/** Fields and buttons without a name, which a screen reader cannot tell */
async function unnamed(page: Page) {
  const found: string[] = []
  for (const role of ['link', 'button', 'textbox', 'combobox', 'checkbox'] as const) {
    // All in one call: a long list has more than 100 of them
    found.push(...await page.getByRole(role).evaluateAll((nodes) =>
      nodes.filter((node) => {
        const labels = [...((node as HTMLInputElement).labels ?? [])].map((label) => label.textContent).join('')
        return !(node.getAttribute('aria-label') || labels || node.textContent || '').trim()
      }).map((node) => node.outerHTML.slice(0, 120))
    ))
  }
  return found
}

/** The titles have one h1 at the top and no missing level, and links to different pages have different names */
function badStructure(page: Page) {
  return page.evaluate(() => {
    const shown = <T extends Element>(selector: string) =>
      [...document.querySelectorAll<T & HTMLElement>(selector)].filter((element) => element.checkVisibility({ visibilityProperty: true }))
    const found: string[] = []
    let last = 0
    for (const title of shown('h1, h2, h3, h4, h5, h6')) {
      const level = Number(title.tagName[1])
      if (level > last + 1 || (level === 1 && last > 0)) found.push(`h${level} after h${last}: ${title.textContent}`)
      last = level
    }
    if (last === 0) found.push('no title')
    const pages = new Map<string, string>()
    for (const link of shown<HTMLAnchorElement>('a[href]')) {
      const name = (link.getAttribute('aria-label') ?? link.textContent!).trim()
      const other = pages.get(name) ?? link.href
      if (other !== link.href) found.push(`two links "${name}": ${other} and ${link.href}`)
      pages.set(name, link.href)
    }
    return found
  })
}

/** The control that has the keyboard. `index` is its place in the page, from expectKeyboardWorks */
function focusedControl(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement
    const style = getComputedStyle(element)
    const { x, y, width, height } = element.getBoundingClientRect()
    return {
      index: Number(element.dataset.tab ?? -1),
      hasParts: element.matches('[type=date], [type=time]'),
      html: element.outerHTML.slice(0, 120),
      outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
      x: x + width / 2,
      // In the page, not in the window: focus scrolls, and two rows would look like one
      y: y + height / 2 + window.scrollY,
    }
  })
}

/**
 * Goes through the page with Tab only. Every control must be reached, in the order of the page,
 * with an outline that can be seen. Controls side by side go from right to left.
 */
async function expectKeyboardWorks(page: Page) {
  // A part that comes later would add controls that have no number
  await streamed(page)
  const count = await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    const controls = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary')].filter(
      (element) =>
        !element.matches('[type=hidden], [disabled], [tabindex="-1"]') &&
        element.checkVisibility({ visibilityProperty: true })
    ).filter((element, _index, all) => {
      // Tab stops once in a group of radio buttons, on the chosen one or else the first. Arrows move inside it
      if (!element.matches('[type=radio]')) return true
      const group = all.filter((other) => other.matches(`[type=radio][name="${element.getAttribute('name')}"]`))
      return element === (group.find((radio) => (radio as HTMLInputElement).checked) ?? group[0])
    })
    controls.forEach((element, index) => (element.dataset.tab = String(index)))
    // Start at the top, also after a form or a message took the focus
    document.body.tabIndex = -1
    document.body.focus()
    document.body.removeAttribute('tabindex')
    return controls.length
  })

  const reached: { index: number; x: number; y: number }[] = []
  for (let step = 0; step < count; step++) {
    await pressTab(page)
    let focused = await focusedControl(page)
    // A date or time field has a stop for each of its parts, and one for its calendar or clock
    for (let part = 0; part < 3 && focused.hasParts && focused.index === step - 1; part++) {
      await pressTab(page)
      focused = await focusedControl(page)
    }
    expect(focused.index, `Tab number ${step + 1} is on ${focused.html}`).toBe(step)
    expect(focused.outline, `no visible focus on ${focused.html}`).toBe(true)
    reached.push(focused)
  }

  for (let i = 1; i < reached.length; i++) {
    const [before, after] = [reached[i - 1], reached[i]]
    // The header moves the logout button to the first line on a phone
    if (Math.abs(before.y - after.y) < 10) expect(after.x, 'right to left').toBeLessThan(before.x)
  }
}

async function expectAccessible(page: Page) {
  await streamed(page)
  await page.evaluate(() => document.fonts.ready)
  expect(await lowContrast(page), 'contrast').toEqual([])
  expect(await smallTargets(page), 'touch targets').toEqual([])
  expect(await unnamed(page), 'controls without a name').toEqual([])
  expect(await badStructure(page), 'titles and names of links').toEqual([])
  await expectKeyboardWorks(page)
}

test('the checks find a fault when there is one', async ({ page }) => {
  await page.goto('/login')
  // React would draw a page that is not the one of the server again, without this button
  await ready(page.getByRole('button', { name: messages.login.submit }))
  await page.evaluate(() => {
    const bad = document.createElement('button')
    bad.textContent = 'x'
    Object.assign(bad.style, { color: '#999999', background: '#ffffff', width: '20px', height: '20px', outline: 'none' })
    document.querySelector('main')!.append(bad)
  })
  expect(await lowContrast(page)).toEqual(['2.85: x'])
  expect(await smallTargets(page)).toHaveLength(1)
  await expect(expectKeyboardWorks(page)).rejects.toThrow('no visible focus')
})

test('the walk with Tab waits for the parts of the page that come later', async ({ page }) => {
  await page.goto('/login')
  await ready(page.getByRole('button', { name: messages.login.submit }))
  // What React does with a part in <Suspense>: a comment, and later the part behind it
  await page.evaluate(() => {
    const mark = document.createComment('$?')
    document.querySelector('main')!.prepend(mark)
    setTimeout(() => { mark.data = '$~' }, 300)
    setTimeout(() => {
      const late = Object.assign(document.createElement('a'), { href: '/late', textContent: 'late', id: 'late' })
      Object.assign(late.style, { display: 'block', height: '44px' })
      mark.after(late)
      mark.data = '$'
    }, 600)
  })
  await expectKeyboardWorks(page)
  expect(await page.locator('#late').getAttribute('data-tab')).not.toBeNull()
})

test('the marks of React for a part that comes later are those that the walk waits for', async ({ page }) => {
  await logIn(page, ADMIN)
  const html = await (await page.request.get(ADMIN.home)).text()
  // The part itself comes at the end of the same answer, so its mark is still there. A new React could have other marks
  expect(html).toContain('<!--$?-->')
  expect(html).toContain('"$~"')
})

// The rows of the table, so a new page is checked too
for (const who of ['visitor', 'ADMIN', 'TEACHER', 'STUDENT'] satisfies Who[]) {
  test(`contrast, size, names and keyboard on the pages of ${who}`, async ({ page }) => {
    if (who !== 'visitor') await logIn(page, USERS[who])
    // Each page once, with a role that may open it
    const rows = PAGES.filter((row) => {
      const first = row.allow === 'public' ? 'visitor' : row.allow === 'any' ? 'STUDENT' : Array.isArray(row.allow) ? row.allow[0] : row.allow
      return first === who && destination(row, who, ids) === pathOf(row, ids)
    })
    test.setTimeout(30_000 + rows.length * 3000) // The table grows with the site. Each check has its own limit
    // For example a text that the browser writes in another way than the server: React then draws the whole page again
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    for (const row of rows) {
      await test.step(pathOf(row, ids), async () => {
        await page.goto(pathOf(row, ids))
        await expect(page).toHaveURL(pathOf(row, ids))
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(messages.examTakingNew.loading)).toHaveCount(0)
        // What waits for admin comes a moment after the page, and must be checked too
        await expect(page.getByRole('status').getByText(messages.ui.pending)).toHaveCount(0)
        await expectAccessible(page)
        expect(errors, 'errors of the scripts').toEqual([])
      })
    }
  })
}

// The browser of iPhones ignores the smallest height of a <select> that has its own look
test('the lists to choose from are large enough in WebKit too', async ({ page: chrome, context: chromeContext, baseURL, viewport }) => {
  await logIn(chrome, ADMIN)
  const browser = await webkit.launch()
  try {
    const context = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } })
    // WebKit drops a Secure cookie over http, so it gets the session of Chromium
    await context.addCookies((await chromeContext.cookies()).map((cookie) => ({ ...cookie, secure: false })))
    const page = await context.newPage()
    await page.goto('/admin/exams')
    expect(await page.getByRole('combobox').count()).toBeGreaterThan(1)
    expect(await smallTargets(page)).toEqual([])
    await expectNoSidewaysScroll(page)
  } finally {
    await browser.close()
  }
})

test('the messages of the login, and the pages for a missing page and a wrong role', async ({ page }) => {
  await page.goto('/login?expired=1')
  await expect(page.getByText(messages.auth.sessionExpired)).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: messages.login.submit }).click()
  await expect(page.getByText(messages.account.idNumberInvalid)).toBeVisible()
  await expectAccessible(page)
  await submitLogin(page, STUDENT, WRONG_ID)
  await expect(page.getByText(messages.auth.invalidCredentials)).toBeVisible()
  await expectAccessible(page)

  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: messages.notFound.title })).toBeVisible()
  await expectAccessible(page)

  await logIn(page, STUDENT)
  await page.goto(ADMIN.home)
  await expect(page).toHaveURL('/403')
  await expectAccessible(page)
})

test('the errors of the account form, the list with its pages, and the dialog', async ({ page }) => {
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create')
  await page.getByRole('button', { name: messages.accounts.create.title }).click()
  await expect(page.getByText(messages.account.nameInvalid)).toBeVisible()
  await expectAccessible(page)

  await page.goto('/admin/accounts')
  const open = page.getByRole('button', { name: `${messages.accounts.deactivate.open}: ${other.fullName}` })
  const dialog = page.getByRole('dialog')
  const cancel = dialog.getByRole('button', { name: messages.ui.cancel })

  // With the keyboard only. A key before the page is ready does nothing, so it is tried again.
  await expect(async () => {
    await open.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible({ timeout: 1000 })
  }).toPass()
  // The safe choice has the focus
  await expect(cancel).toBeFocused()
  await expect(cancel).toHaveCSS('outline-style', 'solid')
  expect(await lowContrast(page)).toEqual([])
  expect(await smallTargets(page)).toEqual([])
  // The focus stays in the dialog
  for (let i = 0; i < 4; i++) {
    await pressTab(page)
    expect(
      await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog'))
    ).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()
})

test('the preview of many accounts, with right and wrong lines', async ({ page }) => {
  const texts = messages.accounts.many
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create-many')
  const long = 'عبد الرحمن بن محمد بن عبد العزيز التميمي الخليلي '
  const check = page.getByRole('button', { name: texts.check, exact: true })
  await check.click()
  await expect(page.getByText(texts.empty)).toBeVisible()
  await expectAccessible(page)
  await page.getByLabel(texts.lines).fill([
    `${long}\t0599123456\t777000001`, `${long}\t+970 599-123 456\t777000002`, `${long}\t059912345\t7770`,
    `أ\t0599123457\t777000003`, `ب\t0599123457\t777000003`, 'x'.repeat(200),
    `${long}\t+96279912345\t77700004`, `${long}\t599123456\tKB7654321`,
  ].join('\n'))
  await page.getByLabel(messages.accounts.role).selectOption('STUDENT')
  await check.click()
  await expect(page.getByRole('heading', { name: texts.wrongLines })).toBeVisible()
  await expect(page.getByRole('heading', { name: texts.reviewLines })).toBeVisible()
  await expect(page.getByRole('heading', { name: texts.rightLines })).toBeVisible()
  await expectNoSidewaysScroll(page)
  await expectAccessible(page)
  // The dialog: nothing is saved, because nobody confirms it
  await page.getByRole('button', { name: fillText(texts.submit, { count: 3 }), exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expectNoSidewaysScroll(page)
  expect(await lowContrast(page)).toEqual([])
  expect(await smallTargets(page)).toEqual([])
})

// The states of the lecture pages that opening a page does not show, with long names (spec 5, task 38)
test('the lecture pages with a selection, a dialog and messages', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 0, 1)
  await db.subject.update({
    where: { id: course.subject },
    data: { name: `أصول الفقه الإسلامي ومقاصد الشريعة والقواعد الفقهية الكبرى ${course.subjectName}` },
  })
  const lecture = await course.lecture()
  await logIn(page, ADMIN)
  const check = async () => {
    await expectNoSidewaysScroll(page)
    await expectAccessible(page)
  }

  await page.goto(`/admin/lectures?subject=${course.subject}`)
  const box = page.getByRole('checkbox')
  await ready(box)
  await box.check()
  await expect(page.getByRole('button', { name: messages.lectures.new.changeTimes })).toBeVisible()
  await check()
  await page.getByRole('button', { name: messages.lectures.new.changeTimes }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expectNoSidewaysScroll(page)
  expect(await lowContrast(page)).toEqual([])
  expect(await smallTargets(page)).toEqual([])

  await page.goto(`/admin/lectures/${lecture}`)
  const save = page.getByRole('button', { name: messages.lectures.action.save })
  await ready(save)
  await page.getByRole('button', { name: `${messages.lectures.status.ABSENT}: ${course.names[0]}`, exact: true }).click()
  await check()
  await save.click()
  await expect(page.getByText(messages.lectures.saved, { exact: true })).toBeVisible()
  // The history of admin is there after the save
  const history = page.getByText(messages.lectures.new.history)
  await history.click()
  await expect(page.getByRole('heading', { name: course.names[0] })).toBeVisible()
  await check()
})

/** Spec 2, task 55: a class with long names and long lists. `part`: 0 to 2, another one in each test */
async function insertLongNames(testInfo: TestInfo, part: number) {
  const code = `${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}${part}`
  const number = 80 + part * 3
  const long = 'ومقاصد الشريعة الإسلامية والقواعد الفقهية الكبرى وتاريخ التشريع'
  const year = await currentYear()
  const klass = await insertStructureClass(
    year.id, `صف الأسماء الطويلة ${long} ${code}`, 1,
    [1, 2, 3, 4].map((n) => ({ name: `أصول الفقه ${n} ${long} ${code}` }))
  )
  const offerings = klass.offerings.map((offering) => offering.id)
  const name = (n: number | string) => `عبد الرحمن بن محمد بن عبد العزيز التميمي الخليلي ${code} ${n}`
  const teacher = newPerson(testInfo, 14, number, 'TEACHER')
  const teacherId = await insertAccount({ ...teacher, fullName: name('المعلم') }, 'TEACHER')
  await db.teacherAssignment.create({
    data: { offeringId: offerings[0], teacherId, startedById: teacherId, startedOn: new Date() },
  })
  // It sorts first, so it is on the first page
  const student = newPerson(testInfo, 14, number + 1)
  const studentId = await insertAccount({ ...student, fullName: name('00') })
  await insertMember(studentId, klass.id, offerings)
  await insertListStudents(Array.from({ length: 21 }, (_, i) => name(String(i + 1).padStart(2, '0'))), klass.id, offerings)
  const added = newPerson(testInfo, 14, number + 2)
  await insertAccount({ ...added, fullName: name('للإضافة') })
  return { klass, offerings, name, teacher, student, studentId }
}

test('a class with long names and a long list, and its dialogs', async ({ page }, testInfo) => {
  const { klass, name } = await insertLongNames(testInfo, 0)
  const dialog = page.getByRole('dialog')
  const inDialog = async () => {
    await expect(dialog).toBeVisible()
    await expectNoSidewaysScroll(page)
    expect(await lowContrast(page)).toEqual([])
    expect(await smallTargets(page)).toEqual([])
    // The two buttons at the end stay in the window, however long the text is. It scrolls above them
    for (const button of await dialog.locator(':scope > div > div:last-child > button').all()) {
      await expect(button).toBeInViewport({ ratio: 1 })
    }
  }
  /** Every field and button of the dialog is reached with Tab, and then Escape goes back to the opener */
  const closeWithKeyboard = async (opener: ReturnType<Page['getByRole']>) => {
    const controls = await dialog.locator('input, select, textarea, button').count()
    const reached = new Set<string>()
    for (let i = 0; i < controls * 6; i++) {
      await pressTab(page)
      const found = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null
        const own = element?.closest('dialog') && element.matches('input, select, textarea, button')
        return own ? element!.outerHTML : ''
      })
      if (found) reached.add(found)
    }
    expect(reached.size).toBe(controls)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
  }

  await logIn(page, ADMIN)
  await page.goto(`/admin/classes/${klass.id}`)
  const actions = page.getByRole('button', { name: `${messages.academics.action.menu}: ${name('00')} (${klass.name})` })
  await ready(actions)
  await expectNoSidewaysScroll(page)
  await expectAccessible(page)
  await actions.click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await expectNoSidewaysScroll(page)
  expect(await lowContrast(page)).toEqual([])
  expect(await smallTargets(page)).toEqual([])
  await menu.getByRole('menuitem', { name: messages.academics.action.left, exact: true }).click()
  await inDialog()
  await closeWithKeyboard(actions)

  const remove = page.getByRole('button', { name: `${messages.academics.pages.removeSubject}: ${klass.offerings[0].name}` })
  await remove.click()
  await inDialog()
  await dialog.getByRole('button', { name: messages.academics.action.removed }).click()
  await expect(dialog.getByRole('heading', { name: messages.warning.title })).toBeVisible()
  await inDialog()
  await closeWithKeyboard(remove)

  // A warning with a long text for one student
  await page.goto(`/admin/classes/${klass.id}/students/add`)
  const submit = page.getByRole('button', { name: messages.academics.new.addStudents })
  await ready(submit)
  await page.getByLabel(messages.academics.pages.studentSearch).fill(name('للإضافة'))
  await page.getByRole('button', { name: messages.academics.pages.search }).click()
  await expect(page.getByRole('checkbox', { name: /للإضافة/ })).toBeVisible()
  await page.getByRole('checkbox', { name: /للإضافة/ }).check()
  await expectNoSidewaysScroll(page)
  await expectAccessible(page)
  await submit.click()
  await inDialog()
  await closeWithKeyboard(submit)
})

test('the other academic pages of admin with long names and long lists', async ({ page }, testInfo) => {
  const { klass, offerings, studentId } = await insertLongNames(testInfo, 1)
  await logIn(page, ADMIN)
  for (const path of [`/admin/students/${studentId}`, `/admin/students/${studentId}/transfer`, `/admin/offerings/${offerings[0]}`,
    `/admin/classes/${klass.id}/results`, `/admin/classes/${klass.id}/subjects/add`]) {
    await test.step(path, async () => {
      await page.goto(path)
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
    })
  }
})

test('the academic pages of a teacher and a student with long names and long lists', async ({ page }, testInfo) => {
  const { klass, offerings, teacher, student } = await insertLongNames(testInfo, 2)
  for (const [who, paths] of [
    [teacher, ['/teacher/offerings', `/teacher/offerings/${offerings[0]}`]],
    [student, ['/student/classes', `/student/classes/${klass.id}`, '/student/subjects']],
  ] as const) {
    await page.context().clearCookies()
    await logIn(page, who)
    for (const path of paths) {
      await test.step(path, async () => {
        await page.goto(path)
        await expectNoSidewaysScroll(page)
        await expectAccessible(page)
      })
    }
  }
})

// The pages of the table are there with their messages closed, and maybe before their file is ready
test('the ready results with an open message and the file', async ({ page }) => {
  await logIn(page, ADMIN)
  await page.goto(`/admin/ready-results/${ids.readyExam}?class=${ids.klass}`)
  await page.getByText(messages.readyResults.openFull).click()
  await expect(page.getByRole('img', { name: 'صفحة 1 من 1' })).toBeVisible({ timeout: 20_000 })
  await expectNoSidewaysScroll(page)
  await expectAccessible(page)
})

test('login and logout with the keyboard only', async ({ page }) => {
  await page.goto('/login')
  await pressTab(page)
  await expect(page.getByLabel(messages.fields.phoneNumber)).toBeFocused()
  await page.keyboard.type(STUDENT.phoneNumber)
  await pressTab(page)
  await expect(page.getByLabel(messages.fields.idNumber)).toBeFocused()
  await page.keyboard.type(STUDENT.idNumber)
  await pressTab(page)
  await page.keyboard.press('Space')
  await expect(page.getByLabel(messages.login.rememberMe)).toBeChecked()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(STUDENT.home)

  await expect(async () => {
    await page.getByRole('button', { name: messages.navigation.logout }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/login', { timeout: 2000 })
  }).toPass()
})
