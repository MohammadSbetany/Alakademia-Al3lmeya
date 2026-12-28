// @vitest-environment jsdom
import { clearCookies } from '../setup/next-mocks'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { ReportEntry } from '@/components/practice/ReportEntry'
import { db } from '@/lib/db'
import { reportPage } from '@/lib/db/queries/question-reports'
import { messages } from '@/lib/i18n'
import { user } from '../academics/world'
import { content, newQuestion, newVersion } from '../exams/world'
import { logIn } from '../setup/log-in'
import { comeFrom, newPerson } from '../setup/people'
import { banks } from './world'

// The card of a reported question with its real Server Actions (6.4 to 6.6)

vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({}) }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
beforeEach(clearCookies)
afterEach(cleanup)

const t = messages.questionReports
const wait = { timeout: 15_000 }
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}: `) }))
const confirm = async (action: string) => {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: action }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), wait)
}

it('hiding closes no report, "reviewed" closes those on the page, and "undo" opens only the ones of its group', async () => {
  const s = await banks(1, 0)
  const questionId = await newQuestion({ subjectId: s.subjects[0], admin: s.admin })
  const report = async (version = 1) => (await db.questionReport.create({
    data: { studentId: await user('STUDENT'), questionId, version, day: new Date('2026-11-01'), text: 'خطأ', createdAt: new Date('2026-11-01T08:00:00Z') },
  })).id
  const states = async () => Object.fromEntries((await db.questionReport.findMany({ where: { questionId } })).map((r) => [r.id, r.closedAt !== null]))
  const show = async (closed: boolean) => {
    cleanup()
    const [entry] = (await reportPage(db, { closed, subjectId: s.subjects[0] }, 1)).items
    render(<ReportEntry entry={entry} closed={closed} />)
  }
  const [a, b] = [await report(), await report()]
  comeFrom(newPerson().ipAddress)
  await logIn(s.admin)

  await show(false)
  press(messages.questionBank.action.hide)
  await confirm(messages.questionBank.action.hide)
  expect((await db.question.findUniqueOrThrow({ where: { id: questionId } })).hiddenAt).not.toBeNull()
  await newVersion({ admin: s.admin }, questionId, content())
  expect(await states()).toEqual({ [a]: false, [b]: false })

  await show(false)
  expect(screen.getAllByText(t.edited)).toHaveLength(2)
  const late = await report() // After the page was opened
  press(t.action.close)
  await confirm(t.action.close)
  expect(await states()).toEqual({ [a]: true, [b]: true, [late]: false })

  await show(false)
  press(t.action.close)
  await confirm(t.action.close)
  await show(true)
  // The group that was closed last comes first
  fireEvent.click(screen.getAllByRole('button', { name: new RegExp(`^${messages.exams.action.undo}: `) })[0])
  await waitFor(async () => expect(await states()).toEqual({ [a]: true, [b]: true, [late]: false }), wait)
})
