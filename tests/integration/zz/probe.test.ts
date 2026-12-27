import { randomUUID } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { klass, member, saved, user } from '../academics/world'
import { newExam, newMakeup, newQuestion, publish, school, type School } from '../exams/world'
import { startBuiltServer, root } from '../setup/built-server'
import { bank, everythingOf, made, save } from '../practice/world'

const OUT = '/private/tmp/claude-501/s/129028838289/scratchpad/rp/probe.txt'
const log = (...v: unknown[]) => appendFileSync(OUT, v.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n')
const HOUR = 3_600_000
let server: Awaited<ReturnType<typeof startBuiltServer>>
const actions: Record<string, string> = {}
beforeAll(async () => {
  const manifest = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
  for (const [id, a] of Object.entries<any>(manifest.node)) if (a.exportedName) actions[a.exportedName] = id
  server = await startBuiltServer()
}, 60_000)
afterAll(() => server?.stop())

const cookieOf = async (id: string) => `session=${(await db.$transaction((tx) => createSession(tx, id, null, false))).token}`
type R = { status: number; text: string; location: string | null }
async function get(path: string, cookie: string, rsc = false): Promise<R> {
  let url = server.url + path
  for (let i = 0; ; i++) {
    const r = await fetch(url, { redirect: 'manual', headers: { cookie, ...(rsc && { RSC: '1' }) } })
    const location = r.headers.get('location')
    if (rsc && location?.includes('_rsc') && i < 2) { url = new URL(location, url).href; continue }
    return { status: r.status, text: await r.text(), location }
  }
}
const post = async (id: string, cookie: string, body: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(`${server.url}/api/practice-exams/${id}/answers`, { method: 'POST', redirect: 'manual',
    headers: { cookie, origin: server.url, 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
  return { status: r.status, text: await r.text(), location: r.headers.get('location') }
}
const act = async (name: string, path: string, cookie: string, arg: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(server.url + path, { method: 'POST', redirect: 'manual',
    headers: { cookie, origin: server.url, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', 'next-action': actions[name], ...headers }, body: JSON.stringify([arg]) })
  return { status: r.status, text: await r.text(), location: r.headers.get('x-action-redirect') ?? r.headers.get('location') }
}
const short = (r: R) => `${r.status} ${r.location ?? ''} ${r.text.length > 300 ? `[${r.text.length}]` : r.text.replace(/\n/g, '|')}`
/** Every text of this subject's bank that is in the response */
async function leaks(s: Pick<School, 'subjectId'>, r: R) {
  const v = await db.questionVersion.findMany({ where: { question: { subjectId: s.subjectId } } })
  const all = v.flatMap(({ text, options, questionId }) => [text, ...options, questionId])
  return all.filter((x) => r.text.includes(x)).length
}
async function world() {
  const s = await school(2)
  const [id, other] = s.students
  await bank(s, 8)
  const now = new Date(Date.now() - 60_000)
  const done = await made(id, s.subjectId, now)
  await saved(save(id, done, [[1, 1]], true, now))
  const open = await made(id, s.subjectId, now)
  return { s, id, other, done, open, c: await cookieOf(id) }
}
const pages = (w: { done: string; open: string }) => ['/student/practice', `/student/practice/${w.open}`, `/student/practice/${w.open}/result`, `/student/practice/${w.done}`, `/student/practice/${w.done}/result`]

it('who', async () => {
  const w = await world()
  log('actions', Object.keys(actions).filter((a) => /ractice|eport/.test(a)))
  const people = { own: w.c, other: await cookieOf(w.other), teacher: await cookieOf(w.s.teacher), admin: await cookieOf(w.s.admin), visitor: '' }
  for (const [who, c] of Object.entries(people)) {
    for (const path of [...pages(w), '/admin/question-reports', `/student/practice/${randomUUID()}/result`, '/student/practice/x/result']) for (const rsc of [false, true]) {
      const r = await get(path, c, rsc)
      log(who, rsc ? 'RSC' : 'HTML', path.replace(w.open, 'OPEN').replace(w.done, 'DONE'), r.status, r.location ?? '', 'len', r.text.length, 'leaks', await leaks(w.s, r),
        r.text.match(/NEXT_REDIRECT;[^"\\]*/)?.[0] ?? '', /correct|difficulty|EASY|MEDIUM|HARD|version"/.test(r.text) ? 'WORDS ' + r.text.match(/.{20}(correct|difficulty|EASY|MEDIUM|HARD|version").{20}/)?.[0] : '')
    }
    log(who, 'route', short(await post(w.open, c, { answers: [[1, 1]], submit: false })))
    log(who, 'create', short(await act('createPracticeAction', '/student/practice', c, { id: randomUUID(), subjectId: w.s.subjectId, count: '5', ends: null })))
    log(who, 'report', short(await act('reportQuestionAction', `/student/practice/${w.done}/result`, c, { practiceExamId: w.done, place: 2, text: `سر ${who}` })))
    log(who, 'close', short(await act('setReportsClosedAction', '/admin/question-reports', c, { questionId: randomUUID(), reportIds: [randomUUID()], closed: true })))
  }
}, 120_000)

it('open exam', async () => {
  const show = async (label: string, w: Awaited<ReturnType<typeof world>>) => {
    const before = await everythingOf(w.id)
    for (const path of pages(w)) for (const rsc of [false, true]) {
      const r = await get(path, w.c, rsc)
      log(label, rsc ? 'RSC' : 'HTML', path.replace(w.open, 'OPEN').replace(w.done, 'DONE'), r.status, 'leaks', await leaks(w.s, r), 'score', /نتيجتك/.test(r.text))
    }
    log(label, 'route', short(await post(w.open, w.c, { answers: [[1, 1]], submit: false })), short(await post(w.open, w.c, { answers: [], submit: true })), short(await post(w.done, w.c, { answers: [], submit: true })))
    for (const [name, arg] of [['createPracticeAction', { id: randomUUID(), subjectId: w.s.subjectId, count: '5', ends: w.open }], ['reportQuestionAction', { practiceExamId: w.done, place: 1, text: 'x' }]] as const) {
      const r = await act(name, `/student/practice/${w.done}/result`, w.c, arg)
      log(label, name, short(r), 'leaks', await leaks(w.s, r))
    }
    log(label, 'unchanged', JSON.stringify(before) === JSON.stringify(await everythingOf(w.id)))
  }
  const now = { startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR), publishedAt: new Date(Date.now() - 2 * HOUR), durationMinutes: 30 }
  const a = await world(); await publish(a.s.midterm, now); await show('own period', a)
  const b = await world(); await publish(b.s.midterm, { ...now, startsAt: new Date(Date.now() - 9 * HOUR), endsAt: new Date(Date.now() - 8 * HOUR), publishedAt: new Date(Date.now() - 10 * HOUR) })
  await newMakeup(b.s, b.id, now.startsAt, now.endsAt); await show('makeup', b)
  // The same subject in a second class, the exam only there
  const c = await world()
  const name = (await db.subject.findUniqueOrThrow({ where: { id: c.s.subjectId } })).name
  const year = (await db.class.findUniqueOrThrow({ where: { id: c.s.classId } })).academicYearId
  const second = await klass(year, 2, [`${name}@2`])
  await member(c.id, second, second.all, '2026-09-01', { kind: 'REPEAT' as never })
  await publish(await newExam(second.all[0], { type: 'ADDITIONAL', percentage: 5 }), now); await show('second class', c)
  // Submitted, and left the class during the exam
  const d = await world(); await publish(d.s.midterm, now)
  const en = await db.enrollment.findFirstOrThrow({ where: { studentId: d.id } })
  await db.examAttempt.create({ data: { examId: d.s.midterm, studentId: d.id, enrollmentId: en.id, questionOrder: [], startedAt: now.startsAt, endsSetAt: now.startsAt, endsAt: new Date(now.startsAt.getTime() + 1800_000), endKind: 'SUBMITTED', endedAt: new Date(now.startsAt.getTime() + 600_000) } as never }).catch((e) => log('attempt', String(e).slice(-300)))
  await show('submitted attempt', d)
}, 180_000)

it('start of an exam in the middle of many requests', async () => {
  const w = await world()
  const start = new Date(Date.now() + 4000)
  await publish(w.s.midterm, { startsAt: start, endsAt: new Date(Date.now() + HOUR), publishedAt: new Date(Date.now() - HOUR), durationMinutes: 30 })
  const seen = { sentAfterWithText: 0, after: 0, before: 0, savedAfter: 0 }
  const texts = (await db.questionVersion.findMany({ where: { question: { subjectId: w.s.subjectId } } })).map(({ text }) => text)
  let key = 0
  await Promise.all(Array.from({ length: 6 }, async (_, i) => {
    while (Date.now() < start.getTime() + 3000) {
      const sent = Date.now()
      const r = i % 3 === 0 ? await get(`/student/practice/${w.done}/result`, w.c, i === 3) : i % 3 === 1 ? await get(`/student/practice/${w.open}`, w.c) : await post(w.open, w.c, { answers: [[1 + (key++ % 5), 1 + (key % 4)]], submit: false })
      const text = texts.some((t) => r.text.includes(t)) || r.text.includes('"success":true')
      if (sent >= start.getTime()) { seen.after++; if (text) seen.sentAfterWithText++ } else if (text) seen.before++
    }
  }))
  log('race', seen, short(await post(w.open, w.c, { answers: [], submit: true })))
  expect(seen.sentAfterWithText).toBe(0)
}, 60_000)

it('50 a day', async () => {
  const w = await world()
  const ids = Array.from({ length: 30 }, () => randomUUID())
  await db.practiceExam.createMany({ data: Array.from({ length: 40 }, (_, i) => ({ id: randomUUID(), studentId: w.id, subjectId: w.s.subjectId, day: new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(new Date())), dayNumber: i + 3, questionCount: 5, createdAt: new Date(), replacedAt: new Date() })) })
  let ends: string | null = w.open
  const answers: Record<string, number> = {}
  for (let round = 0; round < 6; round++) {
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => act('createPracticeAction', '/student/practice', w.c, { id: ids[(round * 5 + i) % 30], subjectId: w.s.subjectId, count: '5', ends })))
    for (const r of all) { const k = r.text.match(/"error":"[^"]*"|"ask":"[^"]*"|"data":\{"id"/)?.[0] ?? short(r); answers[k] = (answers[k] ?? 0) + 1 }
    ends = (await db.practiceExam.findFirst({ where: { studentId: w.id, submittedAt: null, replacedAt: null } }))?.id ?? null
  }
  log('limit', answers, 'rows', await db.practiceExam.count({ where: { studentId: w.id } }))
  expect(await db.practiceExam.count({ where: { studentId: w.id } })).toBeLessThanOrEqual(50)
}, 60_000)

it('two devices', async () => {
  const w = await world()
  const c2 = await cookieOf(w.id)
  const all = await Promise.all(Array.from({ length: 16 }, (_, i) => post(w.open, i % 2 ? c2 : w.c, { answers: [[1, 1 + (i % 4)], [2, 1 + (i % 4)]], submit: i % 4 === 0 })))
  const row = await db.practiceExam.findUniqueOrThrow({ where: { id: w.open }, include: { questions: { include: { questionVersion: { include: { answerKey: true } } } } } })
  log('two devices', all.map((r) => r.text.match(/OPEN|SUBMITTED|staleData/)?.[0]), 'score', row.score, 'fits', row.questions.filter((q) => q.optionKey === q.questionVersion.answerKey!.correctKey).length)
}, 60_000)

it('big and strange inputs', async () => {
  const w = await world()
  const before = JSON.stringify(await everythingOf(w.id))
  log('300 KB', short(await post(w.open, w.c, `{"answers":[],"submit":false,"x":"${'a'.repeat(300_000)}"}`)))
  log('10 MB', short(await post(w.open, w.c, `{"x":"${'a'.repeat(10_000_000)}"}`)))
  log('deep', short(await post(w.open, w.c, `{"answers":${'['.repeat(100_000)}${']'.repeat(100_000)},"submit":false}`)))
  log('form', short(await post(w.open, w.c, 'answers=1', { 'content-type': 'application/x-www-form-urlencoded' })))
  log('origin', short(await post(w.open, w.c, { answers: [], submit: true }, { origin: 'https://evil.example' })))
  const stream = await fetch(`${server.url}/api/practice-exams/${w.open}/answers`, { method: 'POST', headers: { cookie: w.c, origin: server.url, 'content-type': 'application/json' }, duplex: 'half', body: new Blob(['{"answers":[[1,1]],"submit":true}']).stream() } as RequestInit)
  log('chunked', stream.status, await stream.text())
  log('action other origin', short(await act('createPracticeAction', '/student/practice', w.c, { id: randomUUID(), subjectId: w.s.subjectId, count: '5', ends: w.open }, { origin: 'https://evil.example' })))
  log('action 2 MB', short(await act('reportQuestionAction', '/student/practice', w.c, { practiceExamId: w.done, place: 1, text: 'a'.repeat(2_000_000) })))
  for (const path of ['%00', '..%2f..', `${w.open}%00`, `${w.open}'--`]) log('path', path, short(await get(`/student/practice/${path}/result`, w.c)), short(await post(path, w.c, { answers: [], submit: true })))
  log('page', (await get('/student/practice?page=999999&page=2', w.c)).status, (await get('/student/practice?page=-1', w.c)).status)
  log('unchanged', before === JSON.stringify(await everythingOf(w.id)))
  // Capital letters
  log('CAPITAL route', short(await post(w.open.toUpperCase(), w.c, { answers: [[1, 1]], submit: false })), (await get(`/student/practice/${w.open.toUpperCase()}`, w.c)).status)
}, 60_000)

it('ended session and deactivated', async () => {
  const w = await world()
  await db.session.deleteMany({ where: { userId: w.id } })
  log('ended', short(await post(w.open, w.c, { answers: [], submit: true })), short(await act('createPracticeAction', '/student/practice', w.c, { id: randomUUID(), subjectId: w.s.subjectId, count: '5', ends: w.open })), (await get(`/student/practice/${w.done}/result`, w.c)).location)
  const c = await cookieOf(w.id)
  await db.user.update({ where: { id: w.id }, data: { deactivatedAt: new Date() } })
  const page = await get(`/student/practice/${w.done}/result`, c)
  log('deactivated', short(await post(w.open, c, { answers: [], submit: true })), page.location, await leaks(w.s, page))
}, 60_000)

it('flood by one student', async () => {
  const w = await world(); const v = await world()
  const time = async (f: () => Promise<R>) => { const t = Date.now(); const r = await f(); return [Date.now() - t, r.status, r.text.match(/"error":"[^"]*"/)?.[0] ?? ''] }
  log('quiet', await time(() => post(v.open, v.c, { answers: [[1, 1]], submit: false })), await time(() => get('/student/practice', v.c)))
  const flood = Array.from({ length: 400 }, () => post(w.open, w.c, { answers: [[1, 2]], submit: false }).then((r) => r.text.match(/"error":"[^"]*"|OPEN/)?.[0] ?? String(r.status), (e) => String(e)))
  await new Promise((r) => setTimeout(r, 500))
  const others = []
  for (let i = 0; i < 6; i++) others.push(await time(() => post(v.open, v.c, { answers: [[1, 1]], submit: false })))
  log('during a flood of 400', others)
  const counts: Record<string, number> = {}
  for (const x of await Promise.all(flood)) counts[x] = (counts[x] ?? 0) + 1
  log('flood', counts)
}, 120_000)

it('server log', async () => {
  const texts = (await db.questionVersion.findMany()).flatMap(({ text, options }) => [text, ...options])
  const out = server.output()
  log('server output', out.length, 'texts', texts.filter((t) => out.includes(t)).length, 'سر', out.includes('سر '), out.slice(-1500))
  const audit = await db.auditLog.findMany()
  log('audit', audit.map(({ action, details }) => [action, details]))
})
