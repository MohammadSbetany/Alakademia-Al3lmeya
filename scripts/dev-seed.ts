// Test data for development. Later specs add their own steps at the end of seed().
// Every step looks for what it made before, so the seed can run again.
import type { Role } from '@/generated/prisma/client'
import {
  addClassSubject, assignTeacher, createAcademicYear, createClass, createSubject, hebronDay, newYearDates,
  type ChangeContext, type Day, type Outcome,
} from '@/lib/academics'
import { bookVersion, checkUpload, finishUpload, publishUpload, savePart, startUpload } from '@/lib/books'
import { env } from '@/lib/config/env'
import { db } from '@/lib/db'
import { editionsOf } from '@/lib/db/queries/books'
import { findUserIdByHmac, insertUser } from '@/lib/db/queries/users'
import { computeIdNumberHmac, extractLast4Digits } from '@/lib/security'
import { PART_BYTES } from '@/lib/storage'
import { runScript } from './run-script'
import { testPdf } from './test-pdf'

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
// A server can also have its real database on localhost, so the name counts too
const SAFE_NAME = /^\/(alakademia_dev|alakademia_test\w*)$/

// Not real people. No real ID number starts with these zeros.
const ACCOUNTS = [
  { fullName: 'مدير تجريبي', role: 'ADMIN', phoneNumber: '0590000001', idNumber: '000000001' },
  { fullName: 'معلم تجريبي أول', role: 'TEACHER', phoneNumber: '0590000002', idNumber: '000000002' },
  { fullName: 'معلم تجريبي ثان', role: 'TEACHER', phoneNumber: '0590000003', idNumber: '000000003' },
  { fullName: 'طالب تجريبي أول', role: 'STUDENT', phoneNumber: '0590000004', idNumber: '000000004' },
  { fullName: 'طالب تجريبي ثان', role: 'STUDENT', phoneNumber: '0590000005', idNumber: '000000005' },
  { fullName: 'طالب تجريبي ثالث', role: 'STUDENT', phoneNumber: '0590000006', idNumber: '000000006' },
] satisfies { fullName: string; role: Role; phoneNumber: string; idNumber: string }[]

/** Returns the user IDs in the order of ACCOUNTS. An account that exists is not changed. */
async function seedAccounts(): Promise<string[]> {
  const ids: string[] = []
  for (const { idNumber, ...account } of ACCOUNTS) {
    const idNumberHmac = computeIdNumberHmac(idNumber)
    const found = await findUserIdByHmac(db, idNumberHmac)
    ids.push(
      found?.id ??
        (await insertUser(db, {
          ...account,
          idNumberHmac,
          idNumberLast4: extractLast4Digits(idNumber),
        }))
    )
    console.log(
      `${found ? 'Exists ' : 'Created'} ${account.role.padEnd(7)} phone ${account.phoneNumber}  ID ${idNumber}`
    )
  }
  return ids
}

const BOOK_SUBJECT = 'الفقه (تجريبي)'
const NO_BOOK_SUBJECT = 'التفسير (تجريبي)'
const CLASS = 'صف تجريبي'

/** What an operation gave. The warnings of the academic rules are accepted: this is only test data */
async function done<T>(run: (confirmed: string[]) => Promise<Outcome<T>>): Promise<T> {
  let outcome = await run([])
  if (!outcome.success && 'warnings' in outcome) outcome = await run(outcome.warnings.map((w) => w.fingerprint))
  if (!outcome.success) throw new Error('error' in outcome ? outcome.error : 'warnings')
  return outcome.data
}

/** The academic year that runs now or comes next. Without one, a year with the usual dates */
async function seedYear(ctx: ChangeContext, today: Day) {
  const found = await db.academicYear.findFirst({
    where: { endDate: { gte: new Date(today) } },
    orderBy: { startDate: 'asc' },
    select: { id: true },
  })
  if (found) return found.id
  const dates = newYearDates([], today)
  const second = dates.endDate.slice(0, 4)
  const input = { ...dates, semester1End: `${second}-01-15`, semester2Start: `${second}-02-01` }
  return (await done(() => createAcademicYear(ctx, input))).id
}

async function seedSubject(ctx: ChangeContext, name: string): Promise<string> {
  const found = await db.subject.findUnique({ where: { name }, select: { id: true } })
  return found?.id ?? (await done(() => createSubject(ctx, { name }))).id
}

/** A class of the first study year with both subjects, and the first teacher for both */
async function seedTeaching(ctx: ChangeContext, subjectIds: string[], teacherId: string): Promise<void> {
  const today = hebronDay(ctx.clock())
  const academicYearId = await seedYear(ctx, today)
  const values = { name: CLASS, academicYearId, studyYear: 1 as const }
  const found = await db.class.findFirst({ where: values, select: { id: true } })
  const classId =
    found?.id ?? (await done((confirmed) => createClass(ctx, { ...values, subjects: [], confirmed }))).id

  for (const subjectId of subjectIds) {
    const link = () =>
      db.classSubject.findFirst({ where: { classId, subjectId, removedAt: null }, select: { offeringId: true } })
    if (!(await link())) {
      const added = { classId, studentIds: [], subjectId, semester: 'FIRST' as const, offeringId: null }
      await done((confirmed) => addClassSubject(ctx, { ...added, confirmed }))
    }
    const { offeringId } = (await link())!
    // Also an ended assignment counts: the teacher keeps the book, and a developer may have ended it
    if (await db.teacherAssignment.findFirst({ where: { offeringId, teacherId } })) continue
    await done((confirmed) => assignTeacher(ctx, { offeringId, teacherId, startedOn: today, confirmed }))
  }
}

/** A small generated book, published as the pages of admin do it */
async function seedBook(ctx: ChangeContext, adminId: string, subjectId: string): Promise<void> {
  if ((await editionsOf(db, [subjectId])).length > 0) return
  const file = testPdf({ pages: 12 })
  const { uploadId } = await done(() =>
    startUpload(adminId, { subjectId, fileName: 'sample-book.pdf', sizeBytes: file.length })
  )
  for (let part = 1; (part - 1) * PART_BYTES < file.length; part++) {
    const bytes = new Uint8Array(file.subarray((part - 1) * PART_BYTES, part * PART_BYTES))
    await done(() => savePart(uploadId, part, bytes))
  }
  await done(() => finishUpload(uploadId))
  let checked
  do checked = await done(() => checkUpload(uploadId))
  while (checked.pagesReady < checked.pageCount)
  const version = bookVersion(await editionsOf(db, [subjectId]))
  await done(() => publishUpload(ctx, { subjectId, version, uploadId, target: { kind: 'first', title: null } }))
}

async function seed(): Promise<string | void> {
  // The accounts above are public and work without a password, so they must never reach a database on another computer
  const url = new URL(env.DATABASE_URL)
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has('host')) {
    return 'Development seed runs only on a database of this computer (localhost)'
  }
  if (!SAFE_NAME.test(url.pathname)) {
    return 'Development seed runs only on alakademia_dev or a database whose name starts with alakademia_test'
  }
  const [adminId, teacherId] = await seedAccounts()

  const ctx: ChangeContext = { actor: { id: adminId, role: 'ADMIN' }, ipAddress: null, clock: () => new Date() }
  const withBook = await seedSubject(ctx, BOOK_SUBJECT)
  await seedTeaching(ctx, [withBook, await seedSubject(ctx, NO_BOOK_SUBJECT)], teacherId)
  await seedBook(ctx, adminId, withBook)

  console.log('Each account logs in with its phone and ID number.')
}

if (process.env.NODE_ENV === 'production') {
  console.error('Development seed cannot run in production')
  process.exitCode = 1
} else {
  // Prisma loads a relation inside a transaction with queries side by side, and pg warns about that.
  // It says nothing to a developer who fills a test database
  process.noDeprecation = true
  await runScript(seed)
}
