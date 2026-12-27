import { createHmac, randomUUID } from 'node:crypto'
import { PrismaPg } from '@prisma/adapter-pg'
import type { TestInfo } from '@playwright/test'
import { PrismaClient, type Role } from '../../src/generated/prisma/client'
import { questionKeys } from '../../src/lib/question-bank/text'
import { STUDENT, TEACHER, type Account } from './accounts'
import { e2eDatabase, e2eEnv } from './env'

/** To prepare accounts, and to read what the pages must never show */
export const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: e2eDatabase().url }) })

const HOMES: Record<Role, string> = {
  ADMIN: '/admin/dashboard',
  TEACHER: '/teacher/dashboard',
  STUDENT: '/student/dashboard',
}

/**
 * Numbers and a name that no other test uses, also in the other viewport and in a repeated run.
 * `group` is different in each spec file, `number` in each account of the file.
 */
export function newPerson(testInfo: TestInfo, group: number, number: number, role: Role = 'STUDENT'): Account {
  const viewport = testInfo.project.name === 'mobile' ? 1 : 2
  const code = `${group}${viewport}${String(testInfo.repeatEachIndex).padStart(2, '0')}${String(number).padStart(2, '0')}`
  return {
    fullName: `حساب فحص ${code}`,
    home: HOMES[role],
    // Without a run of zeros, so they are not inside a random ID or another number
    phoneNumber: `0597${code}`,
    idNumber: `731${code}`,
  }
}

export async function insertAccount(person: Account, role: Role = 'STUDENT'): Promise<string> {
  const { id } = await db.user.create({
    data: {
      fullName: person.fullName,
      role,
      phoneNumber: person.phoneNumber,
      idNumberHmac: createHmac('sha256', e2eEnv().HMAC_SECRET).update(person.idNumber).digest('hex'),
      idNumberLast4: person.idNumber.slice(-4),
    },
    select: { id: true },
  })
  return id
}

/** A question of the bank with its first version. A version and its answer belong together */
async function insertQuestion(subjectId: string, addedById: string, text: string): Promise<string> {
  const id = randomUUID()
  const content = { text, options: ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث', 'الخيار الرابع'] }
  const keys = questionKeys(content)
  const createdAt = new Date()
  const version = { questionId: id, number: 1 }
  await db.$transaction([
    db.question.create({ data: { id, subjectId, version: 1, addedById, createdAt, ...keys } }),
    db.questionVersion.create({
      data: { ...version, ...content, exactKey: keys.exactKey, similarKey: keys.similarKey, optionKeys: [1, 2, 3, 4], savedById: addedById, createdAt },
    }),
    db.answerKey.create({ data: { ...version, correctKey: 2, difficulty: 'MEDIUM' } }),
  ])
  return id
}

/** One academic year with a class and a subject, for the addresses of the admin pages */
export async function insertClass(testInfo: TestInfo, group: number) {
  const viewport = testInfo.project.name === 'mobile' ? 0 : 1
  // Years must not overlap, so each spec file, viewport and repeated run has its own
  const start = 2060 + viewport + group * 2 + testInfo.repeatEachIndex * 10 + testInfo.workerIndex * 100
  const code = `${group}-${viewport}-${testInfo.repeatEachIndex}-${testInfo.workerIndex}`
  const day = (year: number, month: string) => new Date(`${year}-${month}T00:00:00Z`)

  const { id: year } = await db.academicYear.create({
    data: {
      startDate: day(start, '09-01'),
      endDate: day(start + 1, '06-30'),
      semester1Start: day(start, '09-01'),
      semester1End: day(start + 1, '01-15'),
      semester2Start: day(start + 1, '02-01'),
      semester2End: day(start + 1, '06-30'),
    },
  })
  const subjectName = `مادة فحص ${code}`
  const { id: subjectId } = await db.subject.create({ data: { name: subjectName } })
  const className = `صف فحص ${code}`
  const { id: klass } = await db.class.create({ data: { name: className, academicYearId: year, studyYear: 1 } })
  const { id: offering } = await db.offering.create({
    data: { subjectId, academicYearId: year, semester: 'FIRST' },
  })
  await db.classSubject.create({
    data: { classId: klass, offeringId: offering, subjectId, semester: 'FIRST', createdAt: new Date() },
  })
  // A student of the class, for the pages of one student
  const person = newPerson(testInfo, group + 4, testInfo.workerIndex)
  const student = await insertAccount(person)
  const startActionId = (await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })).id
  const startedOn = day(2026, '09-01')
  const { id: membershipId } = await db.classMembership.create({
    data: { studentId: student, classId: klass, kind: 'MAIN', startedOn, startActionId, openedAt: new Date() },
  })
  await db.enrollment.create({
    data: {
      studentId: student, membershipId, offeringId: offering, countedStudyYear: 1, countedYearSource: 'CLASS',
      startedOn, startActionId,
    },
  })
  // Of this offering and subject, which nobody teaches
  const foreignLecture = await insertLecture(offering, '2026-10-04', '10:00', '11:00')
  const questionText = `سؤال فحص ${code}`
  const question = await insertQuestion(subjectId, student, questionText)
  return {
    year, klass, offering, student, className, subjectName, studentName: person.fullName,
    foreignLecture, subject: subjectId, question, questionText, own: await insertOwnClass(year, code),
    exam: await insertRunningExam(year, code),
  }
}

async function insertLecture(offeringId: string, on: string, start: string, end: string): Promise<string> {
  const time = (value: string) => new Date(`1970-01-01T${value}:00Z`)
  const { id } = await db.lecture.create({
    data: {
      offeringId, day: new Date(`${on}T00:00:00Z`), startTime: time(start), endTime: time(end),
      createdAt: new Date('2026-09-01T00:00:00Z'),
    },
  })
  return id
}

/**
 * Another class, whose subject the teacher of the tests teaches and the student of the tests takes, with lectures and
 * a question. Their pages show its names, so they are not the ones of the class above, which only admin may see
 */
async function insertOwnClass(year: string, code: string) {
  const startedOn = new Date('2026-09-01T00:00:00Z')
  const subjectName = `مادة خاصة ${code}`
  const className = `صف خاص ${code}`
  const { id: subjectId } = await db.subject.create({ data: { name: subjectName } })
  const { id: classId } = await db.class.create({
    data: { name: className, academicYearId: year, studyYear: 1 },
  })
  const { id: offeringId } = await db.offering.create({ data: { subjectId, academicYearId: year, semester: 'FIRST' } })
  await db.classSubject.create({ data: { classId, offeringId, subjectId, semester: 'FIRST', createdAt: new Date() } })

  const idOf = async (phoneNumber: string) => (await db.user.findFirstOrThrow({ where: { phoneNumber } })).id
  const teacherId = await idOf(TEACHER.phoneNumber)
  const studentId = await idOf(STUDENT.phoneNumber)
  await db.teacherAssignment.create({ data: { offeringId, teacherId, startedById: teacherId, startedOn } })
  const startActionId = (await db.studentAction.create({ data: { studentId, createdAt: new Date() } })).id
  const { id: membershipId } = await db.classMembership.create({
    data: { studentId, classId, kind: 'SUBJECT_ONLY', startedOn, startActionId, openedAt: new Date() },
  })
  const { id: enrollmentId } = await db.enrollment.create({
    data: {
      studentId, membershipId, offeringId, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn, startActionId,
    },
  })

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(new Date())
  // One that runs all day, so the teacher has the form
  const lecture = await insertLecture(offeringId, today, '00:00', '23:59')
  const earlier = await insertLecture(offeringId, '2026-10-05', '10:00', '11:00')
  await insertLecture(offeringId, '2090-01-05', '10:00', '11:00')
  // With a saved value, so the history of admin is there
  const now = new Date()
  await db.attendance.create({
    data: {
      lectureId: earlier, studentId, enrollmentId, membershipId, status: 'PRESENT', createdAt: now, updatedAt: now,
    },
  })
  await db.attendanceValue.create({
    data: { lectureId: earlier, studentId, status: 'PRESENT', savedById: teacherId, savedAt: now },
  })
  const questionText = `سؤال المعلم ${code}`
  const question = await insertQuestion(subjectId, teacherId, questionText)
  return {
    klass: classId, offering: offeringId, student: studentId, className, subjectName,
    subject: subjectId, question, questionText, lecture, earlierLecture: earlier,
  }
}

/** STUDENT takes the final exam of another subject now, for an hour. `code` makes the names unique */
async function insertRunningExam(academicYearId: string, code: string): Promise<string> {
  const now = new Date()
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000)
  const { id: studentId } = await db.user.findFirstOrThrow({ where: { phoneNumber: STUDENT.phoneNumber }, select: { id: true } })
  const { id: subjectId } = await db.subject.create({ data: { name: `مادة امتحان ${code}` } })
  const { id: offeringId } = await db.offering.create({ data: { subjectId, academicYearId, semester: 'FIRST' } })
  const { id: classId } = await db.class.create({ data: { name: `صف امتحان ${code}`, academicYearId, studyYear: 1 } })
  await db.classSubject.create({ data: { classId, offeringId, subjectId, semester: 'FIRST', createdAt: now } })
  const { id: startActionId } = await db.studentAction.create({ data: { studentId, createdAt: now } })
  const start = { studentId, startActionId, startedOn: new Date('2026-09-01T00:00:00Z') }
  const { id: membershipId } = await db.classMembership.create({ data: { ...start, classId, kind: 'SUBJECT_ONLY', openedAt: now } })
  const { id: enrollmentId } = await db.enrollment.create({
    data: { ...start, membershipId, offeringId, countedStudyYear: 1, countedYearSource: 'CLASS' },
  })

  const { id: examId } = await db.exam.create({ data: { offeringId, type: 'FINAL', percentage: 40, createdAt: now } })
  const questionOrder: string[] = []
  for (const position of [1, 2]) {
    const by = { savedById: studentId, createdAt: now }
    const keys = { exactKey: `${code}-${position}`, similarKey: `${code}-${position}` }
    const [questionId, id] = [randomUUID(), randomUUID()]
    // The question and its version need each other, so the database checks them at the end of the transaction
    await db.$transaction([
      db.question.create({ data: { id: questionId, subjectId, version: 1, addedById: studentId, createdAt: now, searchText: '', ...keys } }),
      db.questionVersion.create({
        data: {
          questionId, number: 1, ...by, ...keys,
          text: `سؤال ${position}`, options: ['أول', 'ثان', 'ثالث', 'رابع'], optionKeys: [1, 2, 3, 4],
        },
      }),
      db.answerKey.create({ data: { questionId, number: 1, correctKey: 1, difficulty: 'EASY' } }),
      db.examQuestion.create({ data: { id, examId, questionId, version: 1, position, points: 1, addedAt: now } }),
    ])
    questionOrder.push(id)
  }
  await db.exam.update({
    where: { id: examId }, data: { startsAt: later(-5), endsAt: later(120), durationMinutes: 60, publishedAt: later(-10) },
  })
  await db.examAttempt.create({
    data: { examId, studentId, enrollmentId, startedAt: now, endsSetAt: now, endsAt: later(60), questionOrder },
  })
  return examId
}
