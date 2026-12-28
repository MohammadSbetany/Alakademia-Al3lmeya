import './setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { hebronDay } from '@/lib/academics'
import { computeIdNumberHmac } from '@/lib/security'
import { reachedFrom } from '../unit/source-files'
import { auditProbeFindings, installAuditProbe } from './setup/audit-probe'
import { root, startBuiltServer } from './setup/built-server'
import { execute, giveSiteRights, ROLES, startCluster, type Cluster } from './setup/cluster'
import { migrate } from './setup/migrate'
import { findSecrets, UUID } from './setup/no-secrets'
import { runScript } from './setup/run-script'

// Typical work of the three roles on the production build, with the data of the development seed. Then a search of everything
// that the site printed, of the whole audit table and of the log of PostgreSQL for the ID numbers, HMAC values, phone numbers
// and texts of questions, answers and reasons of its own data. The site runs as the app role in an own PostgreSQL that logs
// every statement, with `log_error_verbosity = terse` as the deployment guide sets it. It needs `npm run build`.

const DATABASE = 'alakademia_test_records' // The development seed wants this beginning
const ADMIN = { phone: '0590000001', id: '000000001', address: '10.30.0.1' }
const TEACHER = { phone: '0590000002', id: '000000002', address: '10.30.0.2' }
const STUDENT = { phone: '0590000004', id: '000000004', address: '10.30.0.4' }
const IN_EXAM = { phone: '0590000005', id: '000000005', address: '10.30.0.5' }
const LEAVING = { phone: '0590000006', id: '000000006', address: '10.30.0.6' }
/** Made by admin during the test */
const NEW = { phone: '0599111222', otherPhone: '0599111333', id: '123456782', otherId: '223456781' }
/** Typed into free texts, where nobody should type them */
const TYPED = { phone: '0599 555 666', id: '987654321', name: 'مراجعة 0599333444' }
const SECRET_TEXTS = [
  'ما الحكم السري في هذه المسألة؟', 'الجواب الأول السري', 'الجواب الثاني السري', 'بلاغ الطالب السري عن السؤال',
  'ما سؤال المعلم السري في هذا الباب؟', 'جواب المعلم السري الصحيح',
]
/** The reason of a change stays in its audit entry, for admin only (academic-structure 21.5), and nowhere else */
const REASON = 'سبب مكتوب لا يراه غير المدير'

let cluster: Cluster
let server: Awaited<ReturnType<typeof startBuiltServer>>
let owner: PrismaClient
let startedAt: Date
const sql = <T = Record<string, string>>(strings: TemplateStringsArray, ...values: unknown[]) =>
  owner.$queryRaw<T[]>(strings, ...values)

beforeAll(async () => {
  cluster = await startCluster()
  // Everything that a host could switch on. The lines of the app role are searched at the end
  for (const setting of ['log_statement = all', 'log_min_duration_statement = 0', 'log_duration = on']) {
    await execute(cluster.url('boss', 'postgres'), `ALTER SYSTEM SET ${setting.replace(' = ', ' = \'')}'`)
  }
  await execute(cluster.url('boss', 'postgres'), 'SELECT pg_reload_conf()')
  await execute(cluster.url('owner', 'postgres'), `CREATE DATABASE ${DATABASE}`)
  const ownerUrl = cluster.url('owner', DATABASE)
  migrate(ownerUrl)
  await installAuditProbe(ownerUrl)
  await giveSiteRights(ownerUrl)
  owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl, options: '-c TimeZone=UTC' }) })

  const env = { DATABASE_URL: cluster.url('app', DATABASE), STORAGE_LOCAL_DIR: process.env.STORAGE_LOCAL_DIR! }
  const seed = await runScript('seed:dev', { env })
  if (seed.status !== 0) throw new Error(`The development seed failed:\n${seed.stderr}`)
  startedAt = new Date()
  server = await startBuiltServer(env)
}, 180_000)

afterAll(async () => {
  await server?.stop()
  await owner?.$disconnect()
  await cluster?.stop()
})

// ---- Requests, as a browser sends them ----

type Person = { phone: string; id: string; address: string; cookie?: string }

const ask = (path: string, person: Person, init: RequestInit = {}) =>
  fetch(server.url + path, {
    redirect: 'manual',
    ...init,
    headers: { 'x-real-ip': person.address, origin: server.url, cookie: person.cookie ?? '', ...(init.headers as Record<string, string>) },
  })

/** A page that the person may open */
async function open(path: string, person: Person): Promise<string> {
  const response = await ask(path, person)
  const body = await response.text()
  if (response.status !== 200) throw new Error(`${path}: ${response.status} ${response.headers.get('location') ?? body.slice(0, 200)}`)
  return body
}

type Known = { exportedName: string; workers: Record<string, unknown> }
const builtActions = () =>
  Object.entries(JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8')).node as Record<string, Known>)

type Answer = { outcome: any; to: string | null; status: number; cookies: string[] } // eslint-disable-line @typescript-eslint/no-explicit-any

/** Calls a Server Action like the browser code of React. A form is the last argument */
async function act(name: string, args: unknown[], person: Person): Promise<Answer> {
  const [id, action] = builtActions().find(([, { exportedName }]) => exportedName === name)!
  const from = Object.keys(action.workers)[0].replace(/^app|\/page$/g, '').replace(/\[\w+\]/g, randomUUID())
  const form = args.find((arg) => arg instanceof FormData)
  let body: string | FormData = JSON.stringify(args)
  if (form) {
    body = new FormData()
    for (const [field, value] of form) body.append(`_1_${field}`, value)
    body.append('0', JSON.stringify(args.map((arg) => (arg === form ? '$K1' : arg))))
  }
  const response = await ask(from, person, {
    method: 'POST',
    headers: { 'next-action': id, accept: 'text/x-component', ...(!form && { 'content-type': 'text/plain;charset=UTF-8' }) },
    body,
  })
  const text = await response.text()
  const result = text.match(/^1:(\{.*\}|\[.*\])$/m)?.[1]
  return {
    outcome: result && JSON.parse(result, (_key, value) => (value === '$undefined' ? undefined : value)),
    to: response.headers.get('x-action-redirect'), status: response.status, cookies: response.headers.getSetCookie(),
  }
}

/** The same again with the warnings that admin saw, like the button "متابعة" */
async function actAndConfirm(name: string, input: Record<string, unknown>, person: Person): Promise<Answer> {
  const first = await act(name, [{ ...input, confirmed: [] }], person)
  if (!first.outcome?.warnings) return first
  const confirmed = (first.outcome.warnings as { fingerprint: string }[]).map(({ fingerprint }) => fingerprint)
  return act(name, [{ ...input, confirmed }], person)
}

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const logIn = (person: Person, idNumber = person.id, phone = person.phone) =>
  act('loginUser', [null, form({ phoneNumber: phone, idNumber })], person)

async function loggedIn(person: Person): Promise<Person> {
  const { cookies, to } = await logIn(person)
  const session = cookies.find((cookie) => cookie.startsWith('session='))?.split(';')[0]
  if (!session || !to) throw new Error(`No login for ${person.phone}`)
  return { ...person, cookie: session }
}

const json = async (method: string, path: string, body: unknown, person: Person) => {
  const response = await ask(path, person, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
  return { status: response.status, body: await response.json().catch(() => null) }
}

const idOf = async ({ phone }: { phone: string }) => (await sql`SELECT id::text FROM users WHERE phone_number = ${phone}`)[0].id
const actions = async () =>
  (await sql`SELECT action FROM audit_logs WHERE created_at >= ${startedAt} ORDER BY created_at`).map(({ action }) => action)

// ---- The work ----

describe('typical work', () => {
  let admin: Person, teacher: Person, student: Person, inExam: Person

  it('visitors: a wrong login, a right one in other digits, and addresses with numbers in them', async () => {
    expect((await logIn({ ...ADMIN, address: '10.30.9.9' }, '999999999')).outcome).toMatchObject({ success: false, error: 'auth.invalidCredentials' })
    const persian = (text: string) => text.replace(/\d/g, (digit) => String.fromCharCode(0x6f0 + Number(digit)))
    expect((await logIn(LEAVING, persian(LEAVING.id), '059-000 0006')).to).toContain('/student/dashboard')
    for (const path of [`/login?phone=${STUDENT.phone}&idNumber=${STUDENT.id}`, `/admin/accounts?search=${STUDENT.phone}`, `/x/${STUDENT.id}`]) {
      expect((await ask(path, { ...STUDENT, address: '10.30.9.9' })).status).toBeLessThan(500)
    }
    ;[admin, teacher, student, inExam] = await Promise.all([ADMIN, TEACHER, STUDENT, IN_EXAM].map(loggedIn))
  })

  it('admin: accounts with their numbers', async () => {
    const search = await act('searchAccounts', [form({ search: STUDENT.phone })], admin)
    const cookie = [admin.cookie, ...search.cookies.map((one) => one.split(';')[0])].join('; ')
    expect(await open('/admin/accounts', { ...admin, cookie })).toContain(STUDENT.phone)

    const create = (phoneNumber: string, idNumber: string) =>
      act('createAccount', [null, form({ fullName: 'طالب الاختبار', phoneNumber, idNumber, role: 'STUDENT' })], admin)
    expect((await create(NEW.phone, NEW.id)).outcome).toMatchObject({ success: true })
    expect((await create(NEW.otherPhone, NEW.id)).outcome).toMatchObject({ success: false, error: 'account.idNumberTaken' })
    const id = await idOf(NEW)
    const edit = await act('editAccount', [null, form({ id, fullName: 'طالب الاختبار الثاني', phoneNumber: NEW.otherPhone, idNumber: NEW.otherId })], admin)
    expect(edit.outcome).toMatchObject({ success: true })
    expect((await act('deactivateAccount', [id], admin)).outcome).toMatchObject({ success: true })
    expect((await act('reactivateAccount', [id], admin)).outcome).toMatchObject({ success: true })
    expect(await actions()).toEqual(expect.arrayContaining([
      'login_failed', 'account_created', 'account_name_updated', 'account_phone_updated', 'account_id_updated',
      'account_deactivated', 'account_reactivated',
    ]))
  })

  it('admin: pages, a subject, a question with its answers, and a student who leaves', async () => {
    const studentId = await idOf(STUDENT)
    const [{ id: examId }] = await sql`SELECT id::text FROM exams WHERE released_at IS NOT NULL ORDER BY created_at LIMIT 1`
    const [{ id: subjectId }] = await sql`SELECT subject_id::text AS id FROM questions LIMIT 1`
    for (const path of [
      '/admin/dashboard', '/admin/accounts', '/admin/classes', '/admin/exams', '/admin/question-bank', '/admin/grades/release',
      '/admin/grades/results', '/admin/grades/decisions', '/admin/ready-results', '/admin/site-status', '/admin/question-reports',
      '/admin/makeup-requests', '/admin/lectures', '/admin/waiting', '/admin/subjects', '/admin/continued-warnings', `/admin/students/${studentId}`,
      `/admin/exams/${examId}`, `/admin/exams/${examId}/preview`, `/admin/question-bank/${subjectId}`,
    ]) await open(path, admin)

    expect((await act('createSubjectAction', [{ name: TYPED.name }], admin)).outcome).toMatchObject({ success: true })
    const [text, ...options] = SECRET_TEXTS
    const question = { id: randomUUID(), subjectId, addAnyway: true }
    const content = { text, options: [options[0], options[1], 'ثالث', 'رابع'], correct: 1, difficulty: 'HARD' }
    expect((await act('createQuestionAction', [{ ...question, content }], admin)).outcome).toMatchObject({ success: true })
    const edited = { id: question.id, seenVersion: 1, addAnyway: true, content: { ...content, correct: 0 } }
    expect((await act('editQuestionAction', [edited], admin)).outcome).toMatchObject({ success: true })
    await act('searchQuestionsAction', [form({ subjectId, search: 'السري' })], admin)

    const [{ id: membershipId }] = await sql`
      SELECT m.id::text FROM class_memberships m JOIN users u ON u.id = m.student_id
      WHERE u.phone_number = ${LEAVING.phone} AND m.ended_on IS NULL AND m.kind = 'MAIN'`
    const reason = `${REASON} ${TYPED.phone} ${TYPED.id}`
    const left = await act('endMembershipAction', [{ membershipId, kind: 'LEFT', reason, endedOn: hebronDay(new Date()) }], admin)
    expect(left.outcome).toEqual({ success: true, data: null })
    expect(await actions()).toEqual(expect.arrayContaining(['subject_created', 'question_created', 'question_updated', 'class_student_left']))
  })

  it('a teacher: pages, a question, and the attendance of a lecture of today', async () => {
    const today = hebronDay(new Date())
    const [{ offering }] = await sql`
      SELECT t.offering_id::text AS offering FROM teacher_assignments t JOIN users u ON u.id = t.teacher_id
      JOIN lectures l ON l.offering_id = t.offering_id AND l.day = ${today}::date
      WHERE u.phone_number = ${TEACHER.phone} AND t.ended_on IS NULL LIMIT 1`
    // The lecture of the seed starts in the morning, and this test also runs at night
    const slot = { day: today, start: '00:00', end: '00:01' }
    const made = await actAndConfirm('createLecturesAction', { offeringId: offering, lectures: [slot] }, admin)
    expect(made.outcome).toMatchObject({ success: true })
    const lectureId: string = made.outcome.data.ids[0]

    const [{ id: examId }] = await sql`SELECT id::text FROM exams WHERE offering_id = ${offering}::uuid LIMIT 1`
    const [{ id: subjectId }] = await sql`SELECT subject_id::text AS id FROM offerings WHERE id = ${offering}::uuid`
    for (const path of [
      '/teacher/dashboard', '/teacher/offerings', `/teacher/offerings/${offering}`, '/teacher/lectures',
      `/teacher/lectures/${lectureId}`, '/teacher/exams', `/teacher/exams/${examId}`, '/teacher/question-bank', '/books',
    ]) await open(path, teacher)

    const content = { text: SECRET_TEXTS[4], options: [SECRET_TEXTS[5], 'ثان', 'ثالث', 'رابع'], correct: 0, difficulty: 'EASY' }
    const question = { id: randomUUID(), subjectId, addAnyway: true, content }
    expect((await act('createQuestionAction', [question], teacher)).outcome).toMatchObject({ success: true })

    const students = await sql`SELECT student_id::text AS id FROM enrollments WHERE offering_id = ${offering}::uuid AND ended_on IS NULL`
    const saved = await json('POST', `/api/lectures/${lectureId}/attendance`, {
      lecture: slot,
      choices: students.map(({ id }, n) => ({ id, value: n % 2 ? 'ABSENT' : 'PRESENT', seen: [null] })),
      confirmed: [],
    }, teacher)
    expect(saved.body).toMatchObject({ success: true, data: { saved: true, notInList: 0 } })
    expect(await actions()).toEqual(expect.arrayContaining(['lecture_created', 'attendance_recorded']))
  })

  it('students: pages, an exam until it is submitted, a practice exam with its answers, and a report', async () => {
    for (const path of [
      '/student/dashboard', '/student/exams', '/student/grades', '/student/classes', '/student/lectures', '/student/attendance',
      '/student/subjects', '/student/practice', '/books',
    ]) await open(path, student)

    const [{ id: attemptId }] = await sql`
      SELECT a.id::text FROM exam_attempts a JOIN users u ON u.id = a.student_id WHERE u.phone_number = ${IN_EXAM.phone} AND a.end_kind IS NULL`
    const { body: { data: { page, tag, questions } } } = await json('POST', `/api/attempts/${attemptId}/page`, {}, inExam)
    const answers = { page, tag, choices: [[questions[0].id, 2, page, 1]], submit: true }
    expect((await json('PUT', `/api/attempts/${attemptId}/answers`, answers, inExam)).body).toMatchObject({ data: { state: 'ENDED' } })

    const [{ id: demo }] = await sql`
      SELECT e.id::text FROM exams e JOIN enrollments n ON n.offering_id = e.offering_id AND n.ended_on IS NULL
      JOIN users u ON u.id = n.student_id
      WHERE u.phone_number = ${STUDENT.phone} AND e.type = 'DEMO' AND e.published_at IS NOT NULL AND e.cancelled_at IS NULL
        AND e.starts_at <= now() AND e.ends_at > now()
        AND NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.student_id = u.id)`
    expect((await json('POST', `/api/exams/${demo}/attempt`, { intro: [] }, student)).body).toMatchObject({ success: true })

    const [{ id: subjectId }] = await sql`
      SELECT p.subject_id::text AS id FROM practice_exams p JOIN users u ON u.id = p.student_id WHERE u.phone_number = ${STUDENT.phone} LIMIT 1`
    const practice = { id: randomUUID(), subjectId, count: '٥', ends: null as string | null }
    let created = await act('createPracticeAction', [practice], student)
    if (created.outcome?.data?.ask === 'UNFINISHED') created = await act('createPracticeAction', [{ ...practice, ends: created.outcome.data.unfinishedId }], student)
    expect(created.outcome).toMatchObject({ success: true, data: { id: practice.id } })
    await open(`/student/practice/${practice.id}`, student)
    const ended = await json('POST', `/api/practice-exams/${practice.id}/answers`, { answers: [[1, 1], [2, 3]], submit: true }, student)
    expect(ended.body).toMatchObject({ success: true })
    await open(`/student/practice/${practice.id}/result`, student)
    const report = { practiceExamId: practice.id, place: 1, text: `${SECRET_TEXTS[3]} ${TYPED.phone} ${TYPED.id}` }
    expect((await act('reportQuestionAction', [report], student)).outcome).toMatchObject({ success: true })
    expect(await actions()).toEqual(expect.arrayContaining(['exam_attempt_submitted', 'exam_attempt_started', 'question_reported']))
  })

  it('admin goes on after a warning: the exam that a student has started is cancelled', async () => {
    const [{ id: examId }] = await sql`
      SELECT e.id::text FROM exams e JOIN exam_attempts a ON a.exam_id = e.id JOIN users u ON u.id = a.student_id
      WHERE u.phone_number = ${STUDENT.phone} AND e.type = 'DEMO' AND e.cancelled_at IS NULL ORDER BY a.started_at DESC LIMIT 1`
    const first = await act('cancelExamAction', [{ examId, confirmed: [] }], admin)
    expect(first.outcome).toMatchObject({ success: false, warnings: [{ warnings: [{ code: 'W31' }] }] })
    expect(await sql`SELECT 1 FROM audit_logs WHERE action = 'exam_cancelled' AND details->>'examId' = ${examId}`).toEqual([])

    expect((await actAndConfirm('cancelExamAction', { examId }, admin)).outcome).toEqual({ success: true, data: null })
    const entries = await sql`
      SELECT details->'warnings' AS warnings, user_id::text AS "userId" FROM audit_logs
      WHERE action = 'exam_cancelled' AND details->>'examId' = ${examId}`
    expect(entries).toEqual([{ warnings: [expect.objectContaining({ code: 'W31' })], userId: await idOf(ADMIN) }])
  })

  it('errors of the database: in an action, and in a page', async () => {
    const ownerUrl = cluster.url('owner', DATABASE)
    // The message of such an error has the whole row
    for (const table of ['users', 'subjects']) await execute(ownerUrl, `ALTER TABLE ${table} ADD CONSTRAINT broken CHECK (false) NOT VALID`)
    const account = form({ fullName: 'حساب لا يحفظ', phoneNumber: '0599888777', idNumber: '323456780', role: 'TEACHER' })
    expect((await act('createAccount', [null, account], admin)).outcome).toMatchObject({ success: false })
    expect((await act('createSubjectAction', [{ name: 'مادة لا تحفظ 0599888666' }], admin)).outcome).toMatchObject({ success: false, error: 'auth.busy' })
    for (const table of ['users', 'subjects']) await execute(ownerUrl, `ALTER TABLE ${table} DROP CONSTRAINT broken`)

    await execute(ownerUrl, 'ALTER TABLE subjects RENAME COLUMN name TO hidden_name')
    const broken = await ask('/admin/subjects', admin)
    const body = await broken.text()
    await execute(ownerUrl, 'ALTER TABLE subjects RENAME COLUMN hidden_name TO name')
    expect(broken.status).toBe(500)
    expect(body).not.toMatch(/prisma|hidden_name|SELECT|subjects"/i)
    expect(server.output()).toMatch(/Creating an account failed: PrismaClient\w+Error/)
    expect(server.output()).toContain('A change of the academic structure failed: PrismaClient')
    expect(server.output()).toContain('The error was in the')
  })
})

// ---- The search ----

describe('after the work', () => {
  let idNumbers: string[]
  let secrets: { what: string; text: string }[]

  beforeAll(async () => {
    const users = await sql`SELECT phone_number AS phone, id_number_hmac AS hmac FROM users`
    // The seed gives each account the number of its phone as ID number
    const candidates = [NEW.id, NEW.otherId, ...users.map(({ phone }) => String(Number(phone.slice(3))).padStart(9, '0'))]
    idNumbers = candidates.filter((id) => users.some(({ hmac }) => hmac === computeIdNumberHmac(id)))
    expect(idNumbers).toHaveLength(users.length)
    idNumbers.push(NEW.id, TYPED.id, '999999999', '323456780')

    const texts = await sql<{ what: string; text: string }>`
      SELECT 'the text of a question' AS what, text FROM question_versions
      UNION SELECT 'an answer of a question', unnest(options) FROM question_versions
      UNION SELECT 'a question before an exam', text FROM exam_intro_questions
      UNION SELECT 'an answer before an exam', text FROM exam_intro_answers WHERE text IS NOT NULL
      UNION SELECT 'the reason of a request', reason FROM makeup_requests
      UNION SELECT 'a report', text FROM question_reports`
    const phones = [...users.map(({ phone }) => phone), NEW.phone, NEW.otherPhone, '0599888777', '0599888666', '0599333444']
    secrets = [
      ...phones.map((text) => ({ what: 'a phone number', text })),
      ...SECRET_TEXTS.map((text) => ({ what: 'a secret text of the test', text })),
      { what: 'a reason of admin', text: REASON },
      // A short answer such as "نعم" is also a normal word
      ...texts.filter(({ text }) => text.trim().length >= 12),
    ]
    expect(secrets.length).toBeGreaterThan(50)
  })

  /** Names what was found, never the secret itself */
  function found(value: string): string[] {
    const plain = value.replace(UUID, '')
    const digits = plain.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf)).replace(/(?<=\d)[\s-](?=\d)/g, '')
    const names = secrets.filter(({ what, text }) => (what === 'a phone number' ? digits : plain).includes(text)).map(({ what }) => what)
    return [...new Set([...findSecrets(value, { idNumbers }), ...names])]
  }

  it('the search finds each kind of secret', () => {
    expect(found(`x ${STUDENT.id} ${computeIdNumberHmac(STUDENT.id)} 059-000 0004 ${SECRET_TEXTS[3]} ${REASON}`).sort()).toEqual([
      '64 hex characters like an HMAC value', '9 digits like an ID number', 'a phone number', 'a reason of admin',
      'a secret text of the test', 'an HMAC value', 'an ID number',
    ])
    expect(found(`x ${SECRET_TEXTS[0]} ${SECRET_TEXTS[1]}`).sort()).toEqual([
      'a secret text of the test', 'an answer of a question', 'the text of a question',
    ])
    expect(found('The error was in the app route /admin/subjects (GET)')).toEqual([])
  })

  it('the site printed none of them', () => {
    expect(server.output().length).toBeGreaterThan(500)
    expect(found(server.output())).toEqual([])
  })

  it('PostgreSQL logged every statement of the site, and none of them', () => {
    const entries = cluster.log().split(/\n(?!\t)/).filter((entry) => entry.startsWith(`${ROLES.app} `))
    expect(entries.filter((entry) => /execute [^:]*: INSERT INTO "public"\."users"/.test(entry)).length).toBeGreaterThan(0)
    expect(entries.filter((entry) => entry.includes('violates check constraint "broken"'))).toHaveLength(2)
    expect(entries.filter((entry) => /^\S+ (DETAIL|CONTEXT|HINT|QUERY):/.test(entry))).toEqual([])
    expect(found(entries.join('\n'))).toEqual([])
  })

  it('the audit log has none of them, and no text of a person but names and reasons without long numbers', async () => {
    const entries = await sql<{ id: string; action: string; details: unknown }>`SELECT id::text, action, details FROM audit_logs`
    expect(entries.length).toBeGreaterThan(200)
    const inEntries = entries.flatMap((entry) => found(JSON.stringify(entry)).map((name) => `${entry.action}: ${name}`))
    // The reason is checked below: it stays, without the numbers
    expect(inEntries).toEqual(['class_student_left: a reason of admin'])

    // Every other text is an ID, a moment, a number or a fixed word. Names: of a class, subject, exam, teacher or student
    const FREE = /^details\.(name|oldName|newName|reason|(old|new)\.name)$|^details\.warnings\[\d+\]\.params\.\w+(\[\d+\])?$/
    const FIXED = /^([A-Z][A-Z0-9_]*|W\d+|\d{4}-\d\d-\d\d(T[\d:.]+Z)?|\d\d:\d\d|\d+(\.\d+)?|)$/
    // A field with such a name may hold IDs and yes or no (shuffleOptions), never a text or the number of an answer
    const SECRET_FIELD = /text|option|answer|correct|chosen|phone|idNumber|hmac|token|secret/i
    const strange: string[] = []
    const look = (action: string, path: string, value: unknown): void => {
      if (Array.isArray(value)) return value.forEach((item, n) => look(action, `${path}[${n}]`, item))
      if (value && typeof value === 'object') return Object.entries(value).forEach(([name, item]) => look(action, `${path}.${name}`, item))
      const text = typeof value === 'string' ? value.replace(UUID, '') : ''
      const key = path.split('.').at(-1)!
      if (SECRET_FIELD.test(key) && (typeof value === 'number' || text !== '')) strange.push(`${action}: the field ${path}`)
      if (FREE.test(path) ? /\p{Nd}{7}/u.test(text) : !FIXED.test(text)) strange.push(`${action}: a text in ${path}`)
    }
    for (const { action, details } of entries) look(action, 'details', details)
    expect([...new Set(strange)]).toEqual([])
    // What admin typed is kept, without the numbers
    const [{ details }] = await sql<{ details: { reason: string } }>`SELECT details FROM audit_logs WHERE action = 'class_student_left' AND created_at >= ${startedAt}`
    expect(details.reason).toBe(`${REASON} …`)
  })

  it('every change of history by the site has its audit entry in the same transaction, and no entry is without a change', async () => {
    expect(await auditProbeFindings(cluster.url('owner', DATABASE))).toEqual([])
  })

  it('every entry of a request has its time and address, and the user when one was logged in', async () => {
    const entries = await sql<{ action: string; user: string | null; address: string | null; at: Date }>`
      SELECT action, user_id::text AS "user", ip_address AS address, created_at AS at FROM audit_logs WHERE created_at >= ${startedAt}`
    expect(entries.length).toBeGreaterThan(15)
    const wrong = entries.filter(({ action, user, address, at }) =>
      !/^10\.30\.\d\.\d$/.test(address ?? '') || (user === null && action !== 'login_failed') || !(at.getTime() <= Date.now()))
    expect(wrong).toEqual([])
  })
})

it('one query of the site reads the audit log, and everything else of it is for the operator, with SQL (docs/incident-plan.md)', () => {
  const files = (readdirSync(join(root, 'src'), { recursive: true }) as string[])
    .filter((file) => /\.(ts|tsx|mjs)$/.test(file) && !file.startsWith('generated'))
  expect(files.length).toBeGreaterThan(300)
  const reading = /auditLog\s*\.\s*(find|count|aggregate|groupBy)|(FROM|JOIN)\s+"?audit_logs/i
  // For admin only: the times an admin continued after a warning. It returns no other entry and no other field (academic-structure 1.17)
  const WARNINGS = 'lib/db/queries/continued-warnings.ts'
  // npm run check:data compares it with the data. It gives only counts and IDs, and nothing in app/ reaches it
  const CHECK = 'lib/db/queries/data-rules.ts'
  expect(files.filter((file) => reading.test(readFileSync(join(root, 'src', file), 'utf8'))).sort()).toEqual([WARNINGS, CHECK])
  expect(files.filter((file) => file.startsWith('app/') && reachedFrom(file).includes(CHECK))).toEqual([])
})
