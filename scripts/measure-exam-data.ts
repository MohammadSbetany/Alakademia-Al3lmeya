// The made-up school of `npm run measure:exam`: one subject, two exams with the same questions, and the students
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { addStudents, createAcademicYear, createClass, createSubject, hebronDay } from '@/lib/academics'
import { createAccount } from '@/lib/accounts'
import { createSession } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { readDatabaseName } from '@/lib/db/queries/operations'
import { insertUser } from '@/lib/db/queries/users'
import { addQuestions, correctQuestion, publishExam, updateExam } from '@/lib/exams'
import { createQuestion } from '@/lib/question-bank'
import { computeIdNumberHmac } from '@/lib/security'
import { offering } from './dev-seed/academics'
import type { Person } from './dev-seed/people'
import { as, done, SeedError } from './dev-seed/tools'
import { yearAround } from './dev-seed/years'

export const QUESTIONS = 50
/** They take the exam before the others, because the first requests of a new server are slow and say nothing */
const WARM_UP = 5
const TEST_NAME = /^alakademia_test_[a-z0-9_]{1,40}$/
/** Only for a database on another computer. Others, such as `host` and `dbname`, would lead to another database */
const ALLOWED = ['sslmode', 'sslrootcert']

/**
 * Why this database must not be used, or null. The accounts of this measurement are made up and can log in, so they
 * must never reach the real database. The address is not shown, because it holds a password
 */
export function refusedMeasureDatabase(address: string | undefined): string | null {
  if (!address) return 'MEASURE_DATABASE_URL is missing. How to run this: docs/deployment.md, "The speed of an exam"'
  const url = URL.parse(address)
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname) {
    return 'MEASURE_DATABASE_URL is not a valid postgresql:// address'
  }
  if (!TEST_NAME.test(url.pathname.slice(1))) {
    return 'Refused: the name of the database must start with alakademia_test_ (small letters, digits and _). Nothing was changed'
  }
  if (url.hash || [...url.searchParams.keys()].some((name) => !ALLOWED.includes(name))) {
    return 'Refused: behind the ? of MEASURE_DATABASE_URL only sslmode and sslrootcert are allowed. Nothing was changed'
  }
  return null
}

/** All migrations, in the new and empty database */
export function migrate(databaseUrl: string): void {
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    // prisma.config.ts does not read .env when DATABASE_URL is set
    env: { ...process.env, DATABASE_URL: databaseUrl, CHECKPOINT_DISABLE: '1' },
    stdio: 'pipe', // Its output has the address of the server
  })
}

/** The same check with the name that the database itself says, and only a new database. After the migrations */
export async function refusedContent(): Promise<string | null> {
  if (!TEST_NAME.test(await readDatabaseName(db))) return 'Refused: this is not a database for tests'
  if ((await db.user.count()) === 0) return null
  return 'The database is not empty. Delete it, create it again, and start again (docs/deployment.md)'
}

export type Student = {
  id: string
  phoneNumber: string
  idNumber: string
  /** The own address, as the proxy in front of the site would say it */
  ip: string
  cookie: string
}
/** `first` with an own address for each student, `second` for the school with one address */
export type World = { admin: Person; first: string; second: string; students: Student[]; warmUp: Student[] }

const LONG = 'ما حكم المسح على الخفين للمقيم والمسافر، وكم مدته لكل منهما، وما الدليل على ذلك من السنة النبوية الشريفة؟ '
// As long as a long question of a real exam, because all of them go to every student
const content = (number: number) => ({
  text: `سؤال ${number}: ${LONG.repeat(2)}`,
  options: ['يوم وليلة للمقيم وثلاثة أيام للمسافر', 'ثلاثة أيام لكل منهما', 'يوم واحد للمسافر', `لا مدة محددة ${number}`],
  correct: number % 4,
  difficulty: 'MEDIUM' as const,
})

const MINUTE = 60_000
/** At most 10 at once: the site has 10 connections to the database, and here nobody is in a hurry */
async function each<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const left = [...items]
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await work(item)
  }))
}

async function readyExam(admin: Person, offeringId: string, type: 'MIDTERM' | 'FINAL', questionIds: string[]): Promise<string> {
  const now = new Date()
  const ctx = as(admin, now)
  const { id: examId } = await db.exam.findFirstOrThrow({ where: { offeringId, type }, select: { id: true } })
  await done((confirmed) => addQuestions(ctx, { examId, questionIds, confirmed }))
  const seen = { name: null, startsAt: null, endsAt: null, durationMinutes: null, shuffleQuestions: false, shuffleOptions: false }
  const wanted = {
    ...seen, durationMinutes: 120, shuffleQuestions: true, shuffleOptions: true,
    startsAt: new Date(now.getTime() - MINUTE), endsAt: new Date(now.getTime() + 180 * MINUTE),
  }
  await done((confirmed) => updateExam(ctx, { examId, seen, wanted, confirmed }))
  await done(() => publishExam(ctx, { examId }))
  return examId
}

/** With the operations of the site, so every row is as in a real exam */
export async function makeWorld(count: number): Promise<World> {
  const now = new Date()
  // Not real people. No real ID number starts with these zeros
  const adminId = await insertUser(db, {
    fullName: 'مدير القياس', role: 'ADMIN', phoneNumber: '0590000001', idNumberHmac: computeIdNumberHmac('000000001'), idNumberLast4: '0001',
  })
  const admin: Person = { id: adminId, role: 'ADMIN' }
  const ctx = as(admin, now)
  const today = hebronDay(now)
  const dates = yearAround(today)
  const year = await done(() => createAcademicYear(ctx, dates))
  const { id: subjectId } = await done(() => createSubject(ctx, { name: 'مادة القياس' }))
  const newClass = { name: 'صف القياس', academicYearId: year.id, studyYear: 1 as const, subjects: [] }
  const { id: classId } = await done((confirmed) => createClass(ctx, { ...newClass, confirmed }))
  const offeringId = await offering(ctx, { classId, subjectId, semester: today <= dates.semester1End ? 'FIRST' : 'SECOND' })

  const people = Array.from({ length: count + WARM_UP }, (_, i): Student => ({
    id: '',
    phoneNumber: `0591${String(i).padStart(6, '0')}`,
    idNumber: `0001${String(i).padStart(5, '0')}`,
    ip: `10.20.${i >> 8}.${i & 255}`,
    cookie: '',
  }))
  await each(people, async (person) => {
    const account = { fullName: `طالب القياس ${Number(person.idNumber.slice(4)) + 1}`, role: 'STUDENT', ...person }
    const outcome = await createAccount({ id: adminId, ipAddress: null }, account)
    if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'warnings')
    const idNumberHmac = computeIdNumberHmac(person.idNumber)
    person.id = (await db.user.findUniqueOrThrow({ where: { idNumberHmac }, select: { id: true } })).id
    const { token } = await db.$transaction((tx) => createSession(tx, person.id, person.ip, false))
    person.cookie = `session=${token}`
  })
  const added = { classId, studentIds: people.map(({ id }) => id), offeringIds: [offeringId], startedOn: today }
  await done((confirmed) => addStudents(ctx, { ...added, confirmed }))

  const questionIds = Array.from({ length: QUESTIONS }, () => randomUUID())
  for (const [i, id] of questionIds.entries()) {
    const outcome = await createQuestion(ctx, { id, subjectId, content: content(i + 1), addAnyway: true })
    if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'questionBank.duplicate')
  }
  const first = await readyExam(admin, offeringId, 'MIDTERM', questionIds)
  const second = await readyExam(admin, offeringId, 'FINAL', questionIds)
  // A database that has been in use for a while knows how large its tables are, and chooses its plans by that
  await db.$executeRaw`ANALYZE`
  return { admin, first, second, students: people.slice(0, count), warmUp: people.slice(count) }
}

/** Admin corrects the text of one question while the exam runs. Returns the new text */
export async function correctOneQuestion(admin: Person, examId: string): Promise<string> {
  const row = await db.examQuestion.findFirstOrThrow({
    where: { examId }, orderBy: { position: 'asc' },
    select: { id: true, version: true, questionVersion: { include: { answerKey: true } } },
  })
  const { text, options, optionKeys, answerKey } = row.questionVersion
  const corrected = `${text} (تصحيح)`
  await done(async (confirmed) => {
    const outcome = await correctQuestion(as(admin, new Date()), {
      examId, examQuestionId: row.id, seenVersion: row.version, bankVersion: null, addAnyway: true, confirmed,
      content: { text: corrected, options, correct: optionKeys.indexOf(answerKey!.correctKey), difficulty: answerKey!.difficulty },
    })
    if ('reason' in outcome) throw new SeedError(outcome.reason)
    return outcome
  })
  return corrected
}

export type Expected = { attemptId: string; answers: Map<string, number> }

/** Compares the database with what the site confirmed: the number of choices that are not there, and of attempts that are not submitted */
export async function compareSaved(examId: string, expected: Expected[]): Promise<{ lost: number; notSubmitted: number }> {
  const attempts = await db.examAttempt.findMany({ where: { examId }, select: { id: true, endKind: true } })
  const submitted = new Set(attempts.filter(({ endKind }) => endKind === 'SUBMITTED').map(({ id }) => id))
  const rows = await db.examAnswer.findMany({ where: { examId }, select: { attemptId: true, questionId: true, optionKey: true } })
  const saved = new Map(rows.map((row) => [`${row.attemptId} ${row.questionId}`, row.optionKey]))
  let lost = 0
  for (const { attemptId, answers } of expected) {
    for (const [questionId, option] of answers) if (saved.get(`${attemptId} ${questionId}`) !== option) lost++
  }
  return { lost, notSubmitted: expected.filter(({ attemptId }) => !submitted.has(attemptId)).length }
}
