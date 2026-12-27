import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import TransferPage from '@/app/admin/students/[id]/transfer/page'
import { getTransferPage, hebronDay } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, user, year, type TestClass } from './world'

const texts = messages.academics
const run = (id: string, query: Record<string, string> = {}) => () =>
  TransferPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })

beforeEach(clearCookies)

// The year runs now: its first semester has ended when today is in the second one
const today = hebronDay(new Date())
const start = Number(today.slice(0, 4)) - (today.slice(5) < '09-01' ? 1 : 0)

let student: string
let old: TestClass
let target: TestClass

beforeAll(async () => {
  const current = await year(start)
  old = await klass(current, 2, ['فقه@1', 'نحو@2', 'تفسير@2'])
  target = await klass(current, 2, ['فقه@1', 'نحو@2', 'عقيدة@2'], {})
  // The same offering of نحو with both classes, so it moves
  const shared = await klass(current, 2, ['نحو@2'], { 'نحو@2': target.o['نحو@2'] })
  old = { ...old, o: { ...old.o, 'نحو@2': shared.o['نحو@2'] } }
  student = await user('STUDENT', 'طالب النقل')
  await member(student, old, [old.o['فقه@1'], old.o['نحو@2'], old.o['تفسير@2']], `${start}-09-01`)
})

const names = (subjects: { subject: string }[]) => subjects.map((s) => s.subject).sort()

describe('the transfer page', () => {
  itIsOnlyForAdmins(() => run(student)())

  it('shows what stays, moves, ends and is new, for the chosen date', async () => {
    const now = (await getTransferPage(student, { class: target.id }))!
    expect(now.date).toBe(today)
    expect(names(now.plan!.moves)).toEqual(['نحو'])
    expect(names([...now.plan!.ends, ...now.plan!.stays])).toEqual(['تفسير', 'فقه'])
    expect(names(now.plan!.choices)).toContain('عقيدة')

    // On the first day nothing was completed, so both subjects of the old class end
    const past = (await getTransferPage(student, { class: target.id, date: `${start}-09-01` }))!
    expect(names(past.plan!.ends)).toEqual(['تفسير', 'فقه'])
    expect(past.plan!.stays).toEqual([])
    expect(names(past.plan!.continued)).toEqual(['فقه'])
    expect(findSecrets(past)).toEqual([])
  })

  it('shows both classes with their study years, and no internal data', async () => {
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run(student, { class: target.id })())
    for (const text of [old.name, target.name, texts.studyYear[2], texts.new.moves]) expect(html).toContain(text)
    expect(html).not.toContain('countedYearSource')
    expect(findSecrets(html)).toEqual([])
  })

  it('refuses a date before the academic year, and has no plan without a class', async () => {
    const early = (await getTransferPage(student, { class: target.id, date: '2000-01-01' }))!
    expect([early.plan, early.error]).toEqual([null, 'academics.transferDateInvalid'])
    expect((await getTransferPage(student, {}))!.plan).toBeNull()
  })

  it('shows "not found" for another ID', async () => {
    await logInAs('ADMIN')
    await expect(run('x')()).rejects.toMatchObject({ digest: expect.stringContaining('404') })
  })
})
