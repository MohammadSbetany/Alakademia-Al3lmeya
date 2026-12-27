// How fast is an exam with 500 students? (exam-taking 2.11 and 5.7). How to run it and to read the result: docs/deployment.md
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import type { Socket } from 'node:net'
import { availableParallelism, loadavg, tmpdir } from 'node:os'
import path from 'node:path'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import type { AttemptState, Choice, Shown } from '@/lib/exams/attempts'
import { messages } from '@/lib/i18n'
import {
  compareSaved, correctOneQuestion, makeWorld, migrate, QUESTIONS, refusedContent, refusedMeasureDatabase, type Student,
  type World,
} from './measure-exam-data'
import { ask, askJson, isBuilt, openConnections, sendLogin, startSite, type Answer, type Site } from './measure-exam-site'
import { runScript } from './run-script'

const SAVE_EVERY = 10_000
/** One address for everybody, like the Wi-Fi of a school. It belongs to nobody (RFC 5737) */
const SCHOOL = '198.51.100.7'

// ---- What is measured ----

type Kind = 'exam page' | 'login page' | 'login' | 'start' | 'attempt page' | 'open' | 'save' | 'submit'
/** One part of the measurement: the times of every kind of request, and what went wrong */
class Part {
  times = new Map<Kind, number[]>()
  failures = new Map<string, number>()
  problems: string[] = []

  note(kind: Kind, { ms }: Answer, failure: string | null): void {
    this.times.set(kind, [...(this.times.get(kind) ?? []), ms])
    if (failure) this.failures.set(`${kind}: ${failure}`, (this.failures.get(`${kind}: ${failure}`) ?? 0) + 1)
  }

  /** The line of one kind. `allowed`: 95% of the answers, and the slowest one, in milliseconds */
  line(kind: Kind, text: string, wanted: number, allowed?: { most: number; all?: number }): void {
    const times = (this.times.get(kind) ?? []).toSorted((a, b) => a - b)
    const failed = [...this.failures].filter(([name]) => name.startsWith(`${kind}: `)).reduce((sum, [, count]) => sum + count, 0)
    const at = (share: number) => times[Math.min(times.length - 1, Math.floor(times.length * share))] ?? Infinity
    const good = times.length - failed
    const isGood = good === wanted && (!allowed || (at(0.95) <= allowed.most && at(1) <= (allowed.all ?? Infinity)))
    const target = allowed ? ` (allowed: 95% in ${seconds(allowed.most)}${allowed.all ? `, all in ${seconds(allowed.all)}` : ''})` : ''
    const label = `${text}: ${good} of ${wanted} worked`
    this.say(isGood, `${label}. Half in ${seconds(at(0.5))}, 95% in ${seconds(at(0.95))}, slowest ${seconds(at(1))}${target}`)
  }

  say(isGood: boolean, text: string): void {
    console.log(`${isGood ? 'ok   ' : 'WRONG'} ${text}`)
    if (!isGood) this.problems.push(text)
  }

  end(site: Site): void {
    for (const [name, count] of this.failures) console.log(`      failed: ${name}, ${count} times`)
    for (const line of [...new Set(site.newLines())].slice(0, 5)) console.log(`      log of the site: ${line.slice(0, 200)}`)
  }
}
const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`)

/** Why a page did not come, or null */
const pageFailure = ({ status, text }: Answer): string | null => {
  if (status === 200) return null
  if (status === 429) return 'refused by the request limit'
  return status === 0 ? `no answer (${text})` : `status ${status}`
}
type Reply<T> = { data: T; failure: null } | { data: null; failure: string }
function readReply<T>(answer: Answer): Reply<T> {
  const failure = pageFailure(answer)
  if (failure) return { data: null, failure }
  const reply = JSON.parse(answer.text) as { success: true; data: T } | { success: false; error?: string }
  return reply.success ? { data: reply.data, failure: null } : { data: null, failure: reply.error ?? 'refused' }
}

// ---- One student ----

type Running = Extract<AttemptState, { state: 'RUNNING' }>
/** An open exam in a browser */
type Page = {
  student: Student
  ip: string
  attemptId: string
  page: number
  tag: string
  questions: Shown[]
  place: number
  /** What the site has confirmed */
  answers: Map<string, number>
  /** The correction of admin: whether the first save after it brought the new text */
  corrected: boolean | null
}
type Correction = { text: string; doneAt: number }

class Exam {
  correction: Correction | null = null
  readonly pages: Page[] = []
  /** Requests without a login in each minute. These are the ones that the limit counts for an address */
  readonly visits = new Map<number, number>()
  private readonly site: Site
  private readonly examId: string
  private readonly part: Part

  constructor(site: Site, examId: string, part: Part) {
    this.site = site
    this.examId = examId
    this.part = part
  }

  private async page(kind: Kind, address: string, ip: string, cookie?: string): Promise<Answer> {
    const answer = await ask(this.site, address, { ip, cookie, headers: { accept: 'text/html' } })
    this.part.note(kind, answer, pageFailure(answer))
    return answer
  }

  look = (student: Student, ip = student.ip) => this.page('exam page', `/exams/${this.examId}`, ip, student.cookie)

  /** From the button to the first question, as the browser does it */
  async start(student: Student, ip = student.ip, socket?: Socket): Promise<Page | null> {
    const who = { ip, cookie: student.cookie }
    const started = await askJson(this.site, 'POST', `/api/exams/${this.examId}/attempt`, { intro: [] }, { ...who, socket })
    const start = readReply<{ attemptId: string }>(started)
    this.part.note('start', started, start.failure)
    if (!start.data) return null
    const { attemptId } = start.data
    await this.page('attempt page', `/exams/${this.examId}/attempt`, ip, student.cookie)
    const opened = await askJson(this.site, 'POST', `/api/attempts/${attemptId}/page`, {}, who)
    const open = readReply<Running>(opened)
    const failure = open.failure ?? (open.data.questions?.length === QUESTIONS ? null : 'not all questions')
    this.part.note('open', opened, failure)
    if (!open.data || failure) return null
    const { page, tag, questions } = open.data
    const opening = { student, ip, attemptId, page: page!, tag, questions: questions!, place: 0, answers: new Map(), corrected: null }
    this.pages.push(opening)
    return opening
  }

  /** `rounds` answers, one every 10 seconds. The first one after `wait` */
  async answer(p: Page, wait: number, rounds: number): Promise<void> {
    const begin = performance.now() + wait
    for (let round = 0; round < rounds; round++) {
      await sleep(Math.max(0, begin + round * SAVE_EVERY - performance.now()))
      const { id, options } = p.questions[round % QUESTIONS]
      const { key } = options[(p.place + wait) % 4 | 0]
      const choice: Choice = [id, key, p.page, ++p.place]
      const sentAt = performance.now()
      const saved = await this.put(p, [choice], false)
      const { data, failure } = readReply<AttemptState>(saved)
      const stopped = failure ?? (data.state === 'RUNNING' ? null : data.state)
      this.part.note('save', saved, stopped)
      if (stopped || data?.state !== 'RUNNING') continue
      p.answers.set(id, key)
      if (data.questions) Object.assign(p, { questions: data.questions, tag: data.tag })
      // A save that was sent before the end of the correction can have the old text or the new one
      if (this.correction && sentAt > this.correction.doneAt) {
        p.corrected ??= p.questions.some(({ text }) => text === this.correction!.text)
      }
    }
  }

  async submit(p: Page, socket?: Socket): Promise<void> {
    const answer = await this.put(p, [], true, socket)
    const { data, failure } = readReply<AttemptState>(answer)
    this.part.note('submit', answer, failure ?? (data.state === 'ENDED' && data.by === 'SUBMITTED' ? null : data.state))
  }

  private put({ student, ip, attemptId, page, tag }: Page, choices: Choice[], submit: boolean, socket?: Socket) {
    return askJson(this.site, 'PUT', `/api/attempts/${attemptId}/answers`, { page, tag, choices, submit }, { ip, cookie: student.cookie, socket })
  }

  /** The link of the exam, the login, and back to the exam. `mistyped`: the first try has a wrong ID number */
  async logIn(student: Student, ip: string, mistyped: boolean): Promise<boolean> {
    const link = `/login?exam=${this.examId}`
    const count = () => {
      const minute = Math.floor(Date.now() / 60_000)
      this.visits.set(minute, (this.visits.get(minute) ?? 0) + 1)
    }
    count()
    const visit = await ask(this.site, `/exams/${this.examId}`, { ip, headers: { accept: 'text/html' } })
    if (visit.status === 429) this.part.note('login page', visit, pageFailure(visit))
    count()
    const { text: form } = await this.page('login page', link, ip)
    const { phoneNumber, idNumber } = student
    if (mistyped) count()
    if (mistyped) await sendLogin(this.site, link, form, { phoneNumber, idNumber: `0009${idNumber.slice(4)}` }, ip)
    count()
    const answer = await sendLogin(this.site, link, form, { phoneNumber, idNumber }, ip)
    const cookie = answer.headers['set-cookie']?.map((line) => line.split(';')[0]).find((line) => /^session=./.test(line))
    this.part.note('login', answer, cookie ? null : loginFailure(answer))
    if (cookie) student.cookie = cookie
    return cookie !== undefined
  }
}
function loginFailure(answer: Answer): string {
  const { rateLimited, busy } = messages.auth
  if (answer.text.includes(rateLimited)) return 'locked, because too many logins of this address failed'
  return answer.text.includes(busy) && answer.status !== 429 ? 'the site was too busy' : (pageFailure(answer) ?? 'no session')
}

// ---- The two parts ----

type Plan = { seconds: number; rush: number; mistakes: number }

/** Every student at home: 2.11, 5.7 and 8.1 */
async function atHome(site: Site, world: World, { seconds: length }: Plan): Promise<string[]> {
  const { students, first: examId, admin } = world
  const count = students.length
  const part = new Part()
  const exam = new Exam(site, examId, part)
  const rounds = Math.ceil((length * 1000) / SAVE_EVERY)

  const waiting = [...students]
  await Promise.all(Array.from({ length: 20 }, async () => {
    for (let student = waiting.shift(); student; student = waiting.shift()) await exam.look(student)
  }))
  part.line('exam page', 'Look at the exam before the start, 20 at a time', count)

  let sockets = await openConnections(site, count)
  await Promise.all(students.map((student, i) => exam.start(student, undefined, sockets[i])))
  part.line('start', 'Start, all at the same moment', count, { most: 3_000, all: 10_000 })
  part.line('attempt page', 'Then the page of the exam', count)
  part.line('open', `Then its ${QUESTIONS} questions`, count)

  const correct = async () => {
    await sleep(((rounds - 1) * SAVE_EVERY) / 2) // Everybody saves at least once after it
    const begin = performance.now()
    const text = await correctOneQuestion(admin, examId)
    exam.correction = { text, doneAt: performance.now() }
    return performance.now() - begin
  }
  const [correctedIn] = await Promise.all([
    correct(),
    ...exam.pages.map((page, i) => exam.answer(page, (i / count) * SAVE_EVERY, rounds)),
  ])
  part.line('save', `Save an answer every 10 seconds, ${rounds * 10} seconds long`, count * rounds, { most: 1_000 })
  const reached = exam.pages.filter(({ corrected }) => corrected).length
  part.say(reached === count, `A correction of admin in between took ${seconds(correctedIn)}. ${reached} of ${count} pages got the new text with their next save`)

  sockets = await openConnections(site, exam.pages.length)
  await Promise.all(exam.pages.map((page, i) => exam.submit(page, sockets[i])))
  part.line('submit', 'Submit, all at the same moment', count)
  await compare(part, examId, exam)
  part.end(site)
  return part.problems
}

/** All in one school: the request limit sees one address. They come one after the other, log in, start and answer */
async function atSchool(site: Site, world: World, { seconds: length, rush, mistakes }: Plan): Promise<string[]> {
  const { students, second: examId } = world
  const count = students.length
  const part = new Part()
  const exam = new Exam(site, examId, part)
  const rounds = Math.ceil((Math.min(length, 60) * 1000) / SAVE_EVERY)
  const mistyped = Math.round((count * mistakes) / 100)
  await Promise.all(students.map(async (student, i) => {
    await sleep((i / count) * rush * 1000)
    // Spread over all of them
    const isMistyped = Math.floor(((i + 1) * mistyped) / count) > Math.floor((i * mistyped) / count)
    if (!(await exam.logIn(student, SCHOOL, isMistyped))) return
    await exam.look(student, SCHOOL)
    const page = await exam.start(student, SCHOOL)
    if (!page) return
    await exam.answer(page, Math.random() * SAVE_EVERY, rounds)
    await exam.submit(page)
  }))
  part.line('login page', 'Open the login page', count)
  part.line('login', `Log in (${mistyped} students typed a wrong ID number first)`, count)
  part.line('exam page', 'Look at the exam', count)
  part.line('start', 'Start', count, { most: 3_000, all: 10_000 })
  part.line('open', `Get its ${QUESTIONS} questions`, count)
  part.line('save', `Save an answer every 10 seconds, ${rounds * 10} seconds long`, count * rounds, { most: 1_000 })
  part.line('submit', 'Submit', count)
  await compare(part, examId, exam)
  part.end(site)
  console.log(`      The one address: at most ${Math.max(...exam.visits.values())} requests without a login in a minute (the site answers 3000, if LIMIT_VISITORS_PER_MINUTE is not set),`)
  console.log(`      and at most ${site.open.get(SCHOOL)!.most} requests open at the same moment (the proxy in front must allow more)`)
  return part.problems
}

async function compare(part: Part, examId: string, { pages }: Exam): Promise<void> {
  const { lost, notSubmitted } = await compareSaved(examId, pages)
  const confirmed = pages.reduce((sum, { answers }) => sum + answers.size, 0)
  part.say(lost === 0 && notSubmitted === 0, `In the database: ${confirmed - lost} of ${confirmed} confirmed answers, ${pages.length - notSubmitted} of ${pages.length} submissions`)
}

/** A new server is slow with its first requests. So some students take both exams before the others */
async function warmUp(site: Site, { warmUp: students, first, second }: World): Promise<void> {
  for (const examId of [first, second]) {
    const exam = new Exam(site, examId, new Part())
    for (const student of students) {
      await exam.logIn(student, student.ip, false)
      await exam.look(student)
      const page = await exam.start(student)
      if (!page) throw new Error('The first student could not start')
      for (let i = 0; i < 5; i++) await exam.answer(page, 0, 1)
      await exam.submit(page)
    }
  }
}

// ---- The command ----

const USAGE = `Usage: npm run measure:exam -- [--students=500] [--seconds=180] [--rush=45] [--mistakes=10]
  --students  how many students, 1 to 1000
  --seconds   how long they answer, 20 to 500
  --rush      in how many seconds the students of a school arrive, 0 to 300 (0: all at the same moment)
  --mistakes  how many percent of them type a wrong ID number first, 0 to 100`

function readPlan(): (Plan & { students: number }) | null {
  const option = (normal: number) => ({ type: 'string' as const, default: String(normal) })
  try {
    const { values } = parseArgs({ options: { students: option(500), seconds: option(180), rush: option(45), mistakes: option(10) } })
    const plan = { students: Number(values.students), seconds: Number(values.seconds), rush: Number(values.rush), mistakes: Number(values.mistakes) }
    const inside = (value: number, from: number, to: number) => Number.isInteger(value) && value >= from && value <= to
    const isGood = inside(plan.students, 1, 1000) && inside(plan.seconds, 20, 500) && inside(plan.rush, 0, 300) && inside(plan.mistakes, 0, 100)
    return isGood ? plan : null
  } catch {
    return null
  }
}

async function measure(plan: Plan & { students: number }, databaseUrl: string, secret: string): Promise<string | void> {
  const notEmpty = await refusedContent()
  if (notEmpty) return notEmpty
  console.log(`Making ${plan.students} students and two exams…`)
  const world = await makeWorld(plan.students)
  const storageDir = await mkdtemp(path.join(tmpdir(), 'measure-exam-'))
  const site = await startSite(databaseUrl, secret, storageDir)
  try {
    await warmUp(site, world)
    site.newLines() // Only about the start, for example that this database has no separate role for the site
    const cores = availableParallelism()
    const problems: string[] = []
    const parts = [
      ['1. Every student at home, with an own address', atHome],
      [`2. All students in one school, with one address. They arrive within ${plan.rush} seconds`, atSchool],
    ] as const
    for (const [title, run] of parts) {
      const load = loadavg()[0]
      console.log(`\n${title}\n      ${cores} cores, load before it ${load.toFixed(1)}, ${new Date().toISOString()}`)
      const delay = monitorEventLoopDelay({ resolution: 10 })
      delay.enable()
      problems.push(...(await run(site, world, plan)))
      delay.disable()
      const late = delay.percentile(99) / 1e6
      if (load > cores / 2) console.log('      NOTE: the computer was busy before the start, so the times can be too long.')
      if (late > 200) console.log(`      NOTE: this script itself was late by up to ${seconds(late)}, so the times can be too long.`)
    }
    console.log('')
    if (problems.length > 0) return `Not good enough: ${problems.length} of the lines above are WRONG. What to do: docs/deployment.md, "The speed of an exam"`
    console.log('Everything is good.')
  } finally {
    await site.stop()
    await rm(storageDir, { recursive: true, force: true })
  }
}

process.noDeprecation = true
process.on('SIGINT', () => process.exit(130))
const plan = readPlan()
const address = process.env.MEASURE_DATABASE_URL
const refused = plan ? refusedMeasureDatabase(address) : USAGE
if (refused) {
  console.error(refused)
  process.exitCode = 1
} else if (!isBuilt()) {
  console.error('Run `npm run build` first')
  process.exitCode = 1
} else {
  // Never the values of the real site: this command does not read .env, and the secret is only for this run
  const secret = randomBytes(32).toString('hex')
  Object.assign(process.env, { DATABASE_URL: address, HMAC_SECRET: secret, HMAC_SECRET_EXTRA: '', NODE_ENV: 'development', STORAGE_DRIVER: '' })
  await runScript(async () => {
    migrate(address!)
    return measure(plan!, address!, secret)
  })
}
