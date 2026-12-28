import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import AttemptPage from '@/app/exams/[id]/attempt/page'
import ExamPage, { metadata } from '@/app/exams/[id]/page'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { fillText, formatDate, formatDateTime, formatTime, messages } from '@/lib/i18n'
import { newExam, newMakeup, newRequest, publish, published, school, type School } from '../exams/world'
import { logIn } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { newAttempt, newIntro, submitted } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/exams',
  useRouter: () => ({}),
}))

const t = messages.examTaking
const NOW = Date.now()
/** Hours from now */
const at = (hours: number) => new Date(NOW + hours * 3_600_000)

let s: School
let ali: string
let sara: string
beforeAll(async () => {
  s = await school(2)
  ;[ali, sara] = s.students
})

const call = (id: string) => ExamPage({ params: Promise.resolve({ id }) })
/** The page of this student, as elements with all their props (what the browser gets as data), and as HTML */
async function open(studentId: string, examId: string) {
  await logIn(studentId)
  const page = await call(examId)
  return { html: renderToStaticMarkup(page), data: JSON.stringify(page) }
}
/** An exam with two questions. It started an hour ago and has two hours left */
async function exam(data: Prisma.ExamUncheckedUpdateInput = {}, id?: string, of = s) {
  const examId = id ?? (await newExam(of.offeringId))
  await published(of, 2, examId)
  await publish(examId, { startsAt: at(-1), endsAt: at(2), ...data })
  return examId
}

/** 7.9 */
const resultFrom = (moment: Date) => fillText(t.resultFrom, { date: formatDate(moment), time: formatTime(moment) })

describe('the exam page', () => {
  it('shows the data, the rules and the button', async () => {
    const id = await exam({ durationMinutes: 45 })
    const { html } = await open(ali, id)
    const { name } = await db.exam.findUniqueOrThrow({ where: { id } })
    const { name: subject } = await db.subject.findUniqueOrThrow({ where: { id: s.subjectId } })
    for (const text of [
      `${name} - ${subject}`, messages.exams.type.DEMO, t.demo, t.state.OPEN, formatDateTime(at(-1)), formatDateTime(at(2)),
      fillText(messages.examTakingNew.minutes, { count: 45 }), t.rules, t.start, messages.makeups.action.request,
      `${messages.examTakingNew.questionCount}:</dt><dd>2</dd>`, `${messages.examTakingNew.totalPoints}:</dt><dd>2</dd>`,
    ]) expect(html).toContain(text)
    expect(html).not.toContain(`>${t.makeup}<`)
    expect(await db.examAttempt.count({ where: { examId: id } })).toBe(0) // 2.4
  })

  it('holds no question of the exam before the start, and the questions before the exam only when the student can start', async () => {
    const id = await exam()
    await newIntro(id, 1, { text: 'Which book?' })
    const rows = await db.examQuestion.findMany({ where: { examId: id } })
    const ids = rows.flatMap((row) => [row.id, row.questionId])
    const versions = await db.questionVersion.findMany({ where: { questionId: { in: rows.map((row) => row.questionId) } } })
    const texts = versions.flatMap(({ text, options }) => [text, ...options])
    expect(texts).toHaveLength(10)

    const now = await open(ali, id)
    expect(now.data).toContain('Which book?')
    await publish(id, { startsAt: at(1), endsAt: at(3) })
    const early = await open(ali, id)
    expect(early.data).not.toContain('Which book?')
    expect(early.html).toContain(t.state.NOT_YET)
    expect(early.html).not.toContain(t.start)
    for (const { html, data } of [now, early]) {
      for (const secret of [...texts, ...ids]) expect(html + data).not.toContain(secret)
      expect(findSecrets(data)).toEqual([])
    }
  })

  it('the page of a running attempt holds no question either, so no cache and no back button can show one', async () => {
    const id = await exam()
    const attemptId = await newAttempt(id, ali, { startedAt: at(-0.5), endsAt: at(0.5) })
    const rows = await db.examQuestion.findMany({ where: { examId: id } })
    const versions = await db.questionVersion.findMany({ where: { questionId: { in: rows.map((row) => row.questionId) } } })
    const texts = versions.flatMap(({ text, options }) => [text, ...options])
    expect(texts).toHaveLength(10)

    await logIn(ali)
    const page = await AttemptPage({ params: Promise.resolve({ id }) })
    // Only what the screen needs to ask for the questions itself
    expect(page.props).toEqual({ attemptId, examId: id, title: expect.any(String) })
    const data = JSON.stringify(page)
    for (const secret of [...texts, ...rows.flatMap((row) => [row.id, row.questionId])]) expect(data).not.toContain(secret)
  })

  it('has no start button after the end', async () => {
    const { html } = await open(ali, await exam({ startsAt: at(-30), endsAt: at(-23) }))
    expect(html).toContain(t.state.VISIBLE) // A demo exam is released at its end
    expect(html).not.toContain(t.start)
    expect(html).not.toContain(messages.makeups.action.request)
  })

  it('continues a running attempt, and shows how the last one ended', async () => {
    const id = await exam()
    const attemptId = await newAttempt(id, ali, { startedAt: at(-0.5), endsAt: at(0.5) })
    const running = await open(ali, id)
    expect(running.html).toContain(`href="/exams/${id}/attempt"`)
    expect(running.html).toContain(t.resume)
    expect(running.html).not.toContain(t.start)
    expect((await open(sara, id)).html).not.toContain(t.resume)

    await submitted(attemptId, at(-0.1))
    const { html } = await open(ali, id)
    expect(html).toContain(resultFrom(at(2))) // A demo exam
    expect(html).not.toContain(t.start)
    expect(html).not.toContain(t.resume)
  })

  it('says that the time was over, and not that the student sent the answers', async () => {
    const id = await exam()
    const attemptId = await newAttempt(id, ali, { startedAt: at(-0.9), endsAt: at(-0.1) })
    const { html, data } = await open(ali, id)
    for (const text of [`>${t.state.TIME}<`, t.timeOver, resultFrom(at(2))]) expect(html).toContain(text)
    expect(html + data).not.toContain(t.submitted)
    await submitted(attemptId, at(-0.2))
    const sent = await open(ali, id)
    expect(sent.html).toContain(`>${t.state.ENDED}<`)
    for (const text of [t.state.TIME, t.timeOver]) expect(sent.html).not.toContain(text)
  })

  it('says when the result comes, and nothing about a makeup exam or a request of another student (7.9)', async () => {
    const x = await school(3)
    const [mine, other, third] = x.students
    const id = await exam({ startsAt: at(-5), endsAt: at(-2) }, x.midterm, x)
    await submitted(await newAttempt(id, mine, { startedAt: at(-5), endsAt: at(-4) }), at(-4.5))
    const before = await open(mine, id)
    expect(before.html).toContain(resultFrom(at(22)))
    await newMakeup(x, other, at(48), at(50), { examId: id })
    await newRequest(x, third, id)
    const after = await open(mine, id)
    expect(after.html).toBe(before.html)
    expect(after.data).not.toContain(at(50).toISOString())

    // The 24 hours are over, and the exam still waits for the others
    await publish(id, { startsAt: at(-30), endsAt: at(-25) })
    const late = await open(mine, id)
    expect(late.html).toContain(t.resultLater)
    expect(late.html).not.toContain(resultFrom(at(-1)))
    expect(late.html + late.data).not.toContain(at(50).toISOString())
    expect(late.html).not.toContain(formatDate(at(50)))
    // The own makeup exam, submitted before its end
    const makeupId = await newMakeup(x, mine, at(-1), at(5), { examId: id })
    await submitted(await newAttempt(id, mine, { makeupId, startedAt: at(-1), endsAt: at(0.5) }), at(-0.5))
    expect((await open(mine, id)).html).toContain(resultFrom(at(5)))
  })

  it('offers a makeup exam in its own period', async () => {
    const id = await exam({ startsAt: at(-30), endsAt: at(-25), releasedAt: null }, s.midterm)
    await submitted(await newAttempt(id, ali, { startedAt: at(-30), endsAt: at(-29) }), at(-29))
    await newMakeup(s, ali, at(-0.5), at(1), { examId: id })
    const { html } = await open(ali, id)
    for (const text of [`>${t.makeup}<`, t.start, formatDateTime(at(1))]) expect(html).toContain(text)
    expect(html).not.toContain(formatDateTime(at(-25)))
    expect((await open(sara, id)).html).not.toContain(t.start)
  })

  it('shows the points and answers from the release on, only the own ones', async () => {
    const id = await exam({ startsAt: at(-3), endsAt: at(1) })
    const rows = await db.examQuestion.findMany({ where: { examId: id }, orderBy: { position: 'asc' } })
    await db.examQuestion.update({ where: { id: rows[0].id }, data: { points: 3.5 } })
    const attemptId = await newAttempt(id, ali, { startedAt: at(-3), endsAt: at(-2) })
    for (const [place, { id: questionId, questionId: inBank, version: number }] of rows.entries()) {
      const { answerKey, optionKeys } = await db.questionVersion.findUniqueOrThrow({
        where: { questionId_number: { questionId: inBank, number } }, include: { answerKey: true },
      })
      // The first one right, the second one wrong
      const optionKey = optionKeys.find((key) => (key === answerKey!.correctKey) === (place === 0))!
      await db.examAnswer.create({ data: { attemptId, examId: id, questionId, optionKey, page: 1, place: place + 1, savedAt: at(-2.5) } })
    }
    await submitted(attemptId, at(-2))
    const { text } = await db.questionVersion.findFirstOrThrow({ where: { questionId: rows[0].questionId } })
    for (const student of [ali, sara]) {
      const { html, data } = await open(student, id)
      for (const secret of [text, t.correctOne, 'correctKey', rows[0].id]) expect(html + data).not.toContain(secret)
    }

    await publish(id, { startsAt: at(-3), endsAt: at(-1), releasedAt: at(-1) })
    const mine = await open(ali, id)
    for (const word of ['نقاطك: 3.5 من 4.5', text, t.right, t.wrong, t.yours, t.correctOne]) expect(mine.html).toContain(word)
    expect(mine.html).not.toContain(t.unanswered)
    expect(mine.data).not.toMatch(/difficulty|MEDIUM/)
    const hers = await open(sara, id)
    expect(hers.html).toContain(`>${t.state.MISSED}</h2>`)
    expect(hers.html).toContain(t.correctOne)
    for (const word of ['نقاطك', t.yours, t.right, t.wrong, t.unanswered, attemptId]) expect(hers.html + hers.data).not.toContain(word)

    // 11.4: with an open makeup exam, nothing of any attempt
    await newMakeup(s, ali, at(-0.5), at(1), { examId: id })
    const again = await open(ali, id)
    for (const secret of [text, 'correctKey', 'نقاطك', rows[0].id]) expect(again.html + again.data).not.toContain(secret)
    expect(again.html).toContain(t.start)
    expect((await open(sara, id)).html).toContain(t.correctOne)
  })

  it('offers the request until 24 hours after the end of the exam, and then shows its state', async () => {
    const id = await exam({ startsAt: at(-26), endsAt: at(-23) }, s.final)
    const request = messages.makeups.action.request
    expect((await open(sara, id)).html).toContain(request)
    await publish(id, { startsAt: at(-26), endsAt: at(-24.1) })
    expect((await open(sara, id)).html).not.toContain(request)
    await newRequest(s, sara, id)
    const { html, data } = await open(sara, id)
    expect(html).toContain(messages.makeups.state.WAITING)
    expect((await open(ali, id)).data).not.toContain('WAITING')
    expect(data).not.toContain('مرض')
  })

  it('answers the same for an exam of others, a draft, a cancelled one, an unknown and a wrong ID', async () => {
    const other = await school(1)
    const [foreign, draft, cancelled] = [await newExam(other.offeringId), await newExam(s.offeringId), await exam({ cancelledAt: at(-2) })]
    await publish(foreign, { startsAt: at(-1), endsAt: at(2) })
    await logIn(ali)
    for (const id of [foreign, draft, cancelled, randomUUID(), 'x']) expect(await redirectOf(() => call(id))).toBe('/403')
  })

  it('sends staff to their own page, and visitors to the login without a word about the exam', async () => {
    const id = await exam()
    const unknown = randomUUID()
    for (const [user, area] of [[s.admin, 'admin'], [s.teacher, 'teacher']]) {
      await logIn(user)
      for (const examId of [id, unknown]) expect(await redirectOf(() => call(examId))).toBe(`/${area}/exams/${examId}`)
    }
    clearCookies()
    for (const examId of [id, unknown]) expect(await redirectOf(() => call(examId))).toBe(`/login?exam=${examId}`)
    expect(await redirectOf(() => call('x'))).toBe('/login')
    expect(metadata).toEqual({ title: messages.examTakingNew.pageTitle })
  })
})
