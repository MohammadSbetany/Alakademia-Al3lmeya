import { createHmac, randomUUID } from 'node:crypto'
import { PrismaPg } from '@prisma/adapter-pg'
import type { TestInfo } from '@playwright/test'
import { PrismaClient, type Role } from '../../src/generated/prisma/client'
import { questionKeys } from '../../src/lib/question-bank/text'
import { ADMIN, TEACHER, type Account } from './accounts'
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
  const questionText = `سؤال فحص ${code}`
  const question = await insertQuestion(subjectId, student, questionText)
  // Another subject, that TEACHER teaches, so what only admin may see stays without a teacher
  const { id: teacherSubject } = await db.subject.create({ data: { name: `مادة المعلم ${code}` } })
  const taught = await db.offering.create({ data: { subjectId: teacherSubject, academicYearId: year, semester: 'FIRST' } })
  const [teacher, admin] = await Promise.all(
    [TEACHER, ADMIN].map(({ phoneNumber }) => db.user.findFirstOrThrow({ where: { phoneNumber }, select: { id: true } }))
  )
  await db.teacherAssignment.create({
    data: { offeringId: taught.id, teacherId: teacher.id, startedOn: day(2026, '09-01'), startedById: admin.id },
  })
  const teacherQuestionText = `سؤال المعلم ${code}`
  const teacherQuestion = await insertQuestion(teacherSubject, teacher.id, teacherQuestionText)
  return {
    year, klass, offering, student, className, subjectName, studentName: person.fullName, subject: subjectId, question,
    questionText, teacherSubject, teacherQuestion, teacherQuestionText,
  }
}
