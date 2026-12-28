// Made-up data for the tests on real phones (docs/phone-test.md): npm run seed:phone
// It runs the development seed first and then adds its own things. It deletes nothing and is safe to run again
import { randomUUID } from 'node:crypto'
import { env } from '@/lib/config/env'
import { createAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { findUserIdByHmac } from '@/lib/db/queries/users'
import { assignTeacher, createSubject, hebronDay } from '@/lib/academics'
import { toColumn } from '@/lib/academics/calendar'
import { createExam } from '@/lib/exams'
import { createLectures } from '@/lib/lectures'
import { createQuestion } from '@/lib/question-bank'
import { computeIdNumberHmac } from '@/lib/security'
import { join, klass, offering } from './dev-seed/academics'
import { sit } from './dev-seed/attempts'
import { publish } from './dev-seed/exams'
import { seedAll } from './dev-seed/index'
import { refusedDatabase } from './dev-seed/local'
import type { Person } from './dev-seed/people'
import { madeUpQuestion, someQuestions } from './dev-seed/questions'
import { as, done, hoursAfter, pastMoment, seedId, SeedError, type World } from './dev-seed/tools'
import { runScript } from './run-script'
import { otherSecret } from './same-secret'

const SUBJECT = 'فحص الهاتف (تجريبي)'
const CLASS = 'صف فحص الهاتف'
/** How many students have full marks: too many names for a link in the midterm (results-publishing 6.8), a few in the final */
const FULL_MARKS = { MIDTERM: 28, FINAL: 5 }

type Account = { fullName: string; phoneNumber: string; idNumber: string }
// Not real people. No real ID number starts with these zeros
const account = (number: number, fullName: string): Account => ({
  fullName, phoneNumber: `0590000${number}`, idNumber: String(number).padStart(9, '0'),
})
export const PHONE_STUDENTS = {
  iphone: account(101, 'طالب الآيفون'),
  android: account(102, 'طالب الأندرويد'),
}
const EXAMS = [
  { minutes: 30, name: 'فحص الهاتف: 30 دقيقة', questions: 5 },
  { minutes: 3, name: 'فحص الهاتف: 3 دقائق', questions: 3 },
]

async function student(world: World, { idNumber, ...person }: Account): Promise<Person> {
  const find = () => findUserIdByHmac(db, computeIdNumberHmac(idNumber))
  if (!(await find())) {
    const admin = { id: world.people.admin.id, ipAddress: null }
    const outcome = await createAccount(admin, { ...person, role: 'STUDENT', idNumber })
    if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'warnings')
  }
  return { id: (await find())!.id, role: 'STUDENT' }
}

/** `place`: the class of the phones, with its subject, for `npm run measure:pages` */
export async function seedPhoneTest(now: Date): Promise<{ world: World; place: Place }> {
  const world = await seedAll(now)
  const { admin, teacher } = world.people
  const begin = pastMoment(now, world.begin)
  const ctx = as(admin, begin)

  const found = await db.subject.findUnique({ where: { name: SUBJECT }, select: { id: true } })
  const subjectId = found?.id ?? (await done(() => createSubject(ctx, { name: SUBJECT }))).id
  const main = await db.class.findUniqueOrThrow({ where: { id: world.mainClassId } })
  const { semester } = await db.offering.findUniqueOrThrow({ where: { id: world.tafsir.offeringId } })
  const classId = await klass(ctx, CLASS, main.academicYearId, 1)
  const offeringId = await offering(ctx, { classId, subjectId, semester })
  if (!(await db.teacherAssignment.findFirst({ where: { offeringId, teacherId: teacher.id } }))) {
    const input = { offeringId, teacherId: teacher.id, startedOn: hebronDay(begin) }
    await done((confirmed) => assignTeacher(ctx, { ...input, confirmed }))
  }

  for (let number = 201; number <= 208; number++) {
    const id = seedId('phone-question', String(number))
    if (await db.question.findUnique({ where: { id }, select: { id: true } })) continue
    const outcome = await createQuestion(ctx, { id, subjectId, content: madeUpQuestion(number), addAnyway: true })
    if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'questionBank.duplicate')
  }

  const phones: Person[] = []
  for (const person of Object.values(PHONE_STUDENTS)) {
    const added = await student(world, person)
    await join(ctx, added, classId, [offeringId])
    phones.push(added)
  }
  // A lecture of today that the teacher can record at any time of the day. Its list is longer than a phone
  const day = world.today
  if (!(await db.lecture.findFirst({ where: { offeringId, day: toColumn(day) } }))) {
    const lectures = [{ day, start: '00:10', end: '01:40' }]
    await done((confirmed) => createLectures(as(admin, now), { offeringId, lectures, confirmed }))
  }
  for (const type of ['MIDTERM', 'FINAL'] as const) await fullMarks(world, type, { classId, offeringId, subjectId })

  for (const { minutes, name, questions } of EXAMS) {
    // Still open for some days, and no phone has started it. Else a new one with the next number
    const free = await db.exam.findFirst({
      where: {
        offeringId, type: 'DEMO', durationMinutes: minutes, publishedAt: { not: null }, cancelledAt: null,
        endsAt: { gt: hoursAfter(now, 3 * 24) },
        attempts: { none: { studentId: { in: phones.map(({ id }) => id) } } },
      },
      select: { name: true },
    })
    let used = free?.name
    if (!used) {
      used = `${name} (${(await db.exam.count({ where: { offeringId, type: 'DEMO', name: { startsWith: name } } })) + 1})`
      const exam = { id: randomUUID(), offeringId, type: 'DEMO' as const, name: used, percentage: null }
      await done((confirmed) => createExam(as(teacher, begin), { ...exam, confirmed }))
      await publish(world, teacher, exam.id, {
        startsAt: hoursAfter(now, -1), endsAt: hoursAfter(now, 14 * 24), durationMinutes: minutes,
        questions: await someQuestions(subjectId, 0, questions),
      })
    }
    console.log(`Demo exam ready: ${used}`)
  }

  console.log('\nThe accounts for the two phones (phone / ID number):')
  for (const [name, { phoneNumber, idNumber }] of Object.entries(PHONE_STUDENTS)) {
    console.log(`  ${name.padEnd(8)} ${phoneNumber} / ${idNumber}`)
  }
  return { world, place: { classId, offeringId, subjectId } }
}

type Place = { classId: string; offeringId: string; subjectId: string }

/** An exam that ended, for the messages with names in the ready results */
async function fullMarks(world: World, type: keyof typeof FULL_MARKS, { classId, offeringId, subjectId }: Place): Promise<void> {
  const { now, people: { teacher } } = world
  const { id: examId, startsAt } = await db.exam.findFirstOrThrow({
    where: { offeringId, type }, select: { id: true, startsAt: true },
  })
  const start = startsAt ?? hoursAfter(now, -3 * 24)
  if (!startsAt) {
    await publish(world, teacher, examId, {
      startsAt: start, endsAt: hoursAfter(start, 24), durationMinutes: 60, questions: await someQuestions(subjectId, 3, 5),
    })
  }
  const ctx = as(world.people.admin, pastMoment(now, world.begin))
  for (let number = 1; number <= FULL_MARKS[type]; number++) {
    const added = await student(world, account(110 + number, `طالب فحص الرسالة رقم ${number}`))
    await join(ctx, added, classId, [offeringId])
    if (await db.examAttempt.findFirst({ where: { examId, studentId: added.id } })) continue
    await sit(added, examId, { startsAt: hoursAfter(start, 1), answered: 5, right: 5, submittedAfter: 20 })
  }
}

if (process.env.NODE_ENV === 'production') {
  console.error('Phone test data cannot be added in production')
  process.exitCode = 1
} else if (import.meta.main) {
  process.noDeprecation = true
  await runScript(async () => {
    const refused = refusedDatabase(env.DATABASE_URL, 'Phone test data')
    if (refused) return refused
    const stop = await otherSecret()
    if (stop) return stop
    try {
      await seedPhoneTest(new Date())
    } catch (error) {
      if (error instanceof SeedError) return `The phone test data could not be added: ${error.message}`
      throw error
    }
  })
}
