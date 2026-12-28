import { createHmac, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import type { TestInfo } from '@playwright/test'
import { PrismaClient, type Role } from '../../src/generated/prisma/client'
import { testPdf } from '../../scripts/test-pdf'
import { questionKeys } from '../../src/lib/question-bank/text'
import { ADMIN, STUDENT, TEACHER, type Account } from './accounts'
import { e2eDatabase, e2eEnv } from './env'

/** To prepare accounts, and to read what the pages must never show */
export const db = new PrismaClient({
  // UTC like the site. Otherwise a moment is saved some hours wrong
  adapter: new PrismaPg({ connectionString: e2eDatabase().url, options: '-c TimeZone=UTC' }),
})

const HOMES: Record<Role, string> = {
  ADMIN: '/admin/dashboard',
  TEACHER: '/teacher/dashboard',
  STUDENT: '/student/dashboard',
}

/** 0 for mobile, 1 for desktop, 2 for webkit, 3 for firefox. They share one database when they run together */
export const projectNumber = ({ project }: TestInfo) => ({ mobile: 0, desktop: 1, webkit: 2 })[project.name] ?? 3

/**
 * Numbers and a name that no other test uses, also in the other viewport and in a repeated run.
 * `group` is different in each spec file (0 to 49, the list is below), `number` in each account of the file.
 * insertClass() uses `group` + 50 for its student.
 *
 * 0 accessibility (courses), 1 account-management, 2 permissions, 3 accessibility, 4 exam-secrecy, 5 exam-taking, 6 books-admin,
 * 7 books-student, 8 books-reading, 10 attendance, 11 lectures, 12 to 14 academic structure, 15 to 19 question bank, exams and practice,
 * 9 ready-results-secrecy, 20 grades, 21 ready-results, 22 limit, 23 session, 24 journey-year, 25 journey-repeat, 26 journey-corrections,
 * 27 login-flow, 28 session (the page from the memory of the browser), 29 other-time-zone, 30 slow-connection, 31 other-numbers,
 * 32 create-many, 34 create-admin, 40 accounts-table
 */
export function newPerson(testInfo: TestInfo, group: number, number: number, role: Role = 'STUDENT'): Account {
  if (group > 99 || number > 99 || testInfo.repeatEachIndex > 9) throw new Error('These numbers would also be those of another account')
  const code = `${String(group).padStart(2, '0')}${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${String(number).padStart(2, '0')}`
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
const OPTIONS = ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث', 'الخيار الرابع']

export async function insertQuestion(subjectId: string, addedById: string, text: string, options = OPTIONS): Promise<string> {
  const id = randomUUID()
  const content = { text, options }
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
  const person = newPerson(testInfo, group + 50, testInfo.workerIndex)
  const student = await insertAccount(person)
  const startActionId = (await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })).id
  const startedOn = day(2026, '09-01')
  const { id: membershipId } = await db.classMembership.create({
    data: { studentId: student, classId: klass, kind: 'MAIN', startedOn, startActionId, openedAt: new Date() },
  })
  const { id: enrollment } = await db.enrollment.create({
    data: {
      studentId: student, membershipId, offeringId: offering, countedStudyYear: 1, countedYearSource: 'CLASS',
      startedOn, startActionId,
    },
  })
  // Of this offering and subject, which nobody teaches
  const foreignLecture = await insertLecture(offering, '2026-10-04', '10:00', '11:00')
  const questionText = `سؤال فحص ${code}`
  const question = await insertQuestion(subjectId, student, questionText)
  // A book of the subject, for the reader pages. Its page files are real, so the reader shows them
  const [edition, file] = [randomUUID(), randomUUID()]
  const uploadedById = (await db.user.findFirstOrThrow({ where: { role: 'ADMIN' }, select: { id: true } })).id
  await db.$transaction([
    db.bookEdition.create({ data: { id: edition, subjectId, currentFileId: file } }),
    db.bookFile.create({
      data: {
        id: file, editionId: edition, originalName: 'book.pdf', sizeBytes: 1000, pageCount: 3, contentHash: 'hash',
        uploadedById, uploadedAt: new Date(),
      },
    }),
  ])
  const pages = join(e2eEnv().STORAGE_LOCAL_DIR, 'books', file, 'pages')
  mkdirSync(pages, { recursive: true })
  // Without its table of places, which pdfjs rebuilds: its zeros look like the ID numbers of the seed
  const pdf = testPdf({ pages: 1 })
  const bytes = Buffer.concat([pdf.subarray(0, pdf.lastIndexOf('\nxref\n')), Buffer.from('\ntrailer\n<</Root 1 0 R>>\n')])
  for (const page of [1, 2, 3]) writeFileSync(join(pages, `${page}.pdf`), bytes)
  return {
    year, klass, offering, student, enrollment, className, subjectName, studentName: person.fullName, edition, file,
    preview: await insertPreview(subjectId),
    readyExam: await insertReadyExam({ offeringId: offering, studentId: student, enrollmentId: enrollment, questionId: question }),
    foreignLecture, subject: subjectId, question, questionText, own: await insertOwnClass(year, code),
  }
}

/** A new student of a class of `insertClass`, who takes its subject */
export async function insertStudent(person: Account, { klass, offering }: { klass: string; offering: string }) {
  const studentId = await insertAccount(person)
  const startedOn = new Date('2026-09-01T00:00:00Z')
  const startActionId = (await db.studentAction.create({ data: { studentId, createdAt: new Date() } })).id
  const { id: membershipId } = await db.classMembership.create({
    data: { studentId, classId: klass, kind: 'MAIN', startedOn, startActionId, openedAt: new Date() },
  })
  const { id: enrollmentId } = await db.enrollment.create({
    data: {
      studentId, membershipId, offeringId: offering, countedStudyYear: 1, countedYearSource: 'CLASS',
      startedOn, startActionId,
    },
  })
  return { studentId, enrollmentId }
}

type NewExam = {
  offering: string
  subject: string
  addedBy: string
  name: string
  /** One question for each text, with 1 point */
  texts: string[]
  options?: string[]
  /** From now. A start in the past */
  startsIn?: number
  endsIn?: number
  minutes?: number
}

/** A published demo exam */
export async function insertExam({ offering, subject, addedBy, name, texts, options, startsIn = -60, endsIn = 7200, minutes = 60 }: NewExam) {
  const now = Date.now()
  const later = (seconds: number) => new Date(now + seconds * 1000)
  const { id } = await db.exam.create({
    data: { offeringId: offering, type: 'DEMO', name, percentage: 0, createdAt: later(-3600) },
  })
  for (const [index, text] of texts.entries()) {
    const questionId = await insertQuestion(subject, addedBy, text, options)
    await db.examQuestion.create({
      data: { examId: id, questionId, version: 1, position: index + 1, points: 1, addedAt: later(-3600) },
    })
  }
  await db.exam.update({
    where: { id },
    data: { startsAt: later(startsIn), endsAt: later(endsIn), durationMinutes: Math.min(minutes, Math.floor((endsIn - startsIn) / 60)), publishedAt: later(-3600) },
  })
  return id
}

/** A preview with one question and one title, as a Word file leaves it */
async function insertPreview(subjectId: string): Promise<string> {
  const { id: createdById } = await db.user.findFirstOrThrow({ where: { phoneNumber: ADMIN.phoneNumber } })
  const items = [
    { kind: 'other', text: 'عنوان في الملف', object: false },
    {
      kind: 'question', number: 1, text: 'سؤال من ملف Word', correct: 1, difficulty: 'MEDIUM', problems: [], notes: ['marked'],
      options: ['أول', 'ثان', 'ثالث', 'رابع'].map((text, letter) => ({ letter, text })),
    },
  ]
  const data = { subjectId, createdById, fileName: 'questions.docx', fileHash: '0'.repeat(64), items, createdAt: new Date() }
  return (await db.importPreview.create({ data, select: { id: true } })).id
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
  const runningExam = await insertRunningExam({ offeringId, studentId, enrollmentId, questionId: question })
  // Published, with the question, for the pages of one exam
  const examName = `تجريبي ${code}`
  const { id: exam } = await db.exam.create({
    data: {
      offeringId, type: 'DEMO', name: examName, percentage: 0, createdAt: now, publishedAt: now,
      startsAt: new Date('2091-01-05T08:00:00Z'), endsAt: new Date('2091-01-05T10:00:00Z'), durationMinutes: 60,
    },
  })
  await db.examQuestion.create({ data: { examId: exam, questionId: question, version: 1, position: 1, points: 1, addedAt: now } })
  // Practice is closed in the subject of the running exam, so the practice exams are in one more subject
  const practiceSubject = `مادة تدريب ${code}`
  const { id: practiceSubjectId } = await db.subject.create({ data: { name: practiceSubject } })
  const { id: other } = await db.offering.create({ data: { subjectId: practiceSubjectId, academicYearId: year, semester: 'FIRST' } })
  await db.classSubject.create({
    data: { classId, offeringId: other, subjectId: practiceSubjectId, semester: 'FIRST', createdAt: new Date() },
  })
  await db.enrollment.create({
    data: { studentId, membershipId, offeringId: other, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn, startActionId },
  })
  const practice = await insertPractice(studentId, practiceSubjectId, year, code)
  return {
    exam, examName,
    klass: classId, offering: offeringId, student: studentId, className, subjectName,
    subject: subjectId, question, questionText, lecture, earlierLecture: earlier, runningExam, practiceSubject, ...practice,
  }
}

type Taking = { offeringId: string; studentId: string; enrollmentId: string; questionId: string }

/** The student started this final exam now, and has an hour */
async function insertRunningExam({ offeringId, studentId, enrollmentId, questionId }: Taking): Promise<string> {
  const now = new Date()
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000)
  const { id: examId } = await db.exam.create({ data: { offeringId, type: 'FINAL', percentage: 40, createdAt: now } })
  const { id } = await db.examQuestion.create({ data: { examId, questionId, version: 1, position: 1, points: 1, addedAt: now } })
  await db.exam.update({
    where: { id: examId }, data: { startsAt: later(-5), endsAt: later(120), durationMinutes: 60, publishedAt: later(-10) },
  })
  await db.examAttempt.create({
    data: { examId, studentId, enrollmentId, startedAt: now, endsSetAt: now, endsAt: later(60), questionOrder: [id] },
  })
  return examId
}

/** A midterm of three days ago with released results. The student has full marks */
async function insertReadyExam({ offeringId, studentId, enrollmentId, questionId }: Taking): Promise<string> {
  const start = Date.now() - 3 * 86_400_000
  const later = (minutes: number) => new Date(start + minutes * 60_000)
  const { id: examId } = await db.exam.create({ data: { offeringId, type: 'MIDTERM', percentage: 40, createdAt: later(-60) } })
  const { id } = await db.examQuestion.create({ data: { examId, questionId, version: 1, position: 1, points: 1, addedAt: later(-60) } })
  await db.exam.update({
    where: { id: examId }, data: { startsAt: later(0), endsAt: later(120), durationMinutes: 60, publishedAt: later(-10) },
  })
  const { correctKey } = await db.answerKey.findFirstOrThrow({ where: { questionId } })
  const { id: attemptId } = await db.examAttempt.create({
    data: { examId, studentId, enrollmentId, startedAt: later(5), endsSetAt: later(5), endsAt: later(65), questionOrder: [id] },
  })
  await db.examAnswer.create({ data: { attemptId, questionId: id, examId, optionKey: correctKey, page: 1, place: 1, savedAt: later(6) } })
  return examId
}

/** An unfinished practice exam of this subject, a submitted one, and a report about its first question */
async function insertPractice(studentId: string, subjectId: string, academicYearId: string, code: string) {
  const questions: string[] = []
  for (let i = 1; i <= 5; i++) questions.push(await insertQuestion(subjectId, studentId, `سؤال تدريب ${i} ${code}`))
  // Numbers count over one day of a student, so each call has its own day
  const { startDate: day } = await db.academicYear.findUniqueOrThrow({ where: { id: academicYearId } })
  const insert = async (dayNumber: number) => {
    const id = randomUUID()
    await db.practiceExam.create({
      data: { id, studentId, subjectId, day, dayNumber, questionCount: questions.length, createdAt: new Date() },
    })
    await db.practiceQuestion.createMany({
      data: questions.map((questionId, i) => ({ practiceExamId: id, place: i + 1, questionId, version: 1 })),
    })
    return id
  }
  // Submitted first: a subject has at most one unfinished one
  const practiceDone = await insert(1)
  await db.practiceExam.update({ where: { id: practiceDone }, data: { submittedAt: new Date(), score: 0 } })
  const practice = await insert(2)
  await db.questionReport.create({
    data: { studentId, questionId: questions[0], version: 1, day, text: 'الإجابة غير صحيحة', createdAt: new Date() },
  })
  return { practice, practiceDone }
}

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(new Date())

/** An academic year that other tests reuse, also after a failed test started a new worker */
async function yearFrom(start: number) {
  const day = (year: number, month: string) => new Date(`${year}-${month}T00:00:00Z`)
  const startDate = day(start, '09-01')
  const found = await db.academicYear.findFirst({ where: { startDate } })
  return found ?? db.academicYear.create({
    data: {
      startDate, endDate: day(start + 1, '06-30'), semester1Start: startDate, semester1End: day(start + 1, '01-15'),
      semester2Start: day(start + 1, '02-01'), semester2End: day(start + 1, '06-30'),
    },
  })
}

type Course = {
  students?: number
  /** One more student, who joins after today and so is not on the list of a lecture of today */
  late?: boolean
}

/**
 * A subject of its own for one lecture test, with a new teacher and a class. `group` is different in each spec file and
 * from the ones of the other tests, `number` in each test of the file (below 50). Its first semester starts in September of `startYear`.
 */
export async function insertCourse(testInfo: TestInfo, group: number, number: number, { students = 3, late = false }: Course = {}) {
  const viewport = projectNumber(testInfo)
  // The next year is of the next group, so webkit and firefox share the one of desktop
  const startYear = 2040 + group * 2 + Math.min(viewport, 1)
  const year = await yearFrom(startYear)
  const code = `${group}${viewport}${String(testInfo.repeatEachIndex).padStart(2, '0')}${String(number).padStart(2, '0')}`
  const subjectName = `مادة حضور ${code}`
  const className = `صف حضور ${code}`
  const { id: subjectId } = await db.subject.create({ data: { name: subjectName } })
  const { id: classId } = await db.class.create({ data: { name: className, academicYearId: year.id, studyYear: 1 } })
  const { id: offering } = await db.offering.create({ data: { subjectId, academicYearId: year.id, semester: 'FIRST' } })
  await db.classSubject.create({ data: { classId, offeringId: offering, subjectId, semester: 'FIRST', createdAt: new Date() } })

  const teacher = newPerson(testInfo, group, number, 'TEACHER')
  const teacherId = await insertAccount(teacher, 'TEACHER')
  const day = new Date('2026-09-01T00:00:00Z')
  await db.teacherAssignment.create({ data: { offeringId: offering, teacherId, startedById: teacherId, startedOn: day } })

  // Only the first one can log in
  const login = newPerson(testInfo, group, number + 50)
  const people: { id: string; name: string }[] = []
  for (let i = 1; i <= students + (late ? 1 : 0); i++) {
    const name = `طالب ${code} ${String(i).padStart(2, '0')}`
    const id = i === 1
      ? await insertAccount({ ...login, fullName: name })
      : (await db.user.create({
          data: { fullName: name, role: 'STUDENT', phoneNumber: '0590000999', idNumberHmac: randomUUID(), idNumberLast4: '0000' },
          select: { id: true },
        })).id
    const startedOn = i > students ? new Date('2099-01-01T00:00:00Z') : day
    const startActionId = (await db.studentAction.create({ data: { studentId: id, createdAt: new Date() } })).id
    const { id: membershipId } = await db.classMembership.create({
      data: { studentId: id, classId, kind: 'MAIN', startedOn, startActionId, openedAt: new Date() },
    })
    await db.enrollment.create({
      data: { studentId: id, membershipId, offeringId: offering, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn, startActionId },
    })
    people.push({ id, name })
  }
  return {
    startYear, subject: subjectId, subjectName, className, offering, teacher, teacherId,
    student: { ...login, fullName: people[0].name },
    names: people.slice(0, students).map((person) => person.name),
    lateName: late ? people[students].name : '',
    /** A lecture of this subject. Without a day: today, the whole day, so it has started */
    lecture: (on = today(), start = '00:00', end = '23:59') => insertLecture(offering, on, start, end),
  }
}

// ---- The academic structure (spec 2) ----

const DAY_MS = 86_400_000
export const daysFromToday = (days: number) => new Date(Date.parse(`${today()}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

/** The academic year that holds today: the one of the development seed, or a new one in the summer */
export async function currentYear() {
  const day = (days: number) => new Date(`${daysFromToday(days)}T00:00:00Z`)
  const found = await db.academicYear.findFirst({ where: { startDate: { lte: day(0) }, endDate: { gte: day(0) } } })
  return found ?? db.academicYear.create({
    data: {
      startDate: day(-120), endDate: day(200), semester1Start: day(-120), semester1End: day(60),
      semester2Start: day(61), semester2End: day(200),
    },
  })
}

/** `count` days before today, but not before the start of the year, which the pages refuse */
export function daysAgoIn(year: { startDate: Date }, count: number) {
  const [day, start] = [daysFromToday(-count), year.startDate.toISOString().slice(0, 10)]
  return day < start ? start : day
}

/** An academic year from September of `start` */
export const pastOrFutureYear = (start: number) => yearFrom(start)

type NewSubjectOfClass = { name: string; semester?: 'FIRST' | 'SECOND'; offeringId?: string; subjectId?: string }

/**
 * A class with a new subject and offering for each name. With `offeringId` it shares that offering of another class,
 * with `subjectId` it gets a new offering of a subject that exists
 */
export async function insertStructureClass(
  yearId: string, name: string, studyYear: 1 | 2 | 3 | 4 = 1, subjects: NewSubjectOfClass[] = []
) {
  const { id } = await db.class.create({ data: { name, academicYearId: yearId, studyYear } })
  const offerings: { id: string; subjectId: string; name: string }[] = []
  // A semester that has not ended, so the pages offer the subjects to a new student
  const { semester1End } = await db.academicYear.findUniqueOrThrow({ where: { id: yearId } })
  const open = semester1End.toISOString().slice(0, 10) < today() ? 'SECOND' : 'FIRST'
  for (const subject of subjects) {
    const semester = subject.semester ?? open
    const shared = subject.offeringId
      ? await db.offering.findUniqueOrThrow({ where: { id: subject.offeringId }, include: { subject: true } })
      : null
    const subjectId =
      shared?.subjectId ?? subject.subjectId ?? (await db.subject.create({ data: { name: subject.name } })).id
    const offeringId =
      shared?.id ?? (await db.offering.create({ data: { subjectId, academicYearId: yearId, semester } })).id
    await db.classSubject.create({ data: { classId: id, offeringId, subjectId, semester, createdAt: new Date() } })
    offerings.push({ id: offeringId, subjectId, name: shared?.subject.name ?? subject.name })
  }
  return { id, name, offerings }
}

/** A student of a class as a main member with these offerings, since `startedOn` */
export async function insertMember(
  studentId: string, classId: string, offeringIds: string[], startedOn = daysFromToday(-30), countedStudyYear: 1 | 2 | 3 | 4 = 1
) {
  const day = new Date(`${startedOn}T00:00:00Z`)
  const startActionId = (await db.studentAction.create({ data: { studentId, createdAt: new Date() } })).id
  const { id: membershipId } = await db.classMembership.create({
    data: { studentId, classId, kind: 'MAIN', startedOn: day, startActionId, openedAt: new Date() },
  })
  for (const offeringId of offeringIds) {
    await db.enrollment.create({
      data: {
        studentId, membershipId, offeringId, countedStudyYear, countedYearSource: 'CLASS', startedOn: day, startActionId,
      },
    })
  }
  return membershipId
}

/** Students who never log in, for long lists */
export async function insertListStudents(names: string[], classId: string, offeringIds: string[]) {
  for (const fullName of names) {
    const { id } = await db.user.create({
      data: { fullName, role: 'STUDENT', phoneNumber: '0590000999', idNumberHmac: randomUUID(), idNumberLast4: '0000' },
      select: { id: true },
    })
    await insertMember(id, classId, offeringIds)
  }
}

/** Ends a membership and its subjects, as "left" with a written reason or as "added by mistake" */
export async function endMember(studentId: string, membershipId: string, kind: 'LEFT' | 'MISTAKE', reason?: string) {
  const recordedById = (await db.user.findFirstOrThrow({ where: { phoneNumber: ADMIN.phoneNumber } })).id
  const actionId = (await db.studentAction.create({ data: { studentId, reason, recordedById, createdAt: new Date() } })).id
  const end = { endedOn: new Date(`${daysFromToday(-2)}T00:00:00Z`), endKind: kind, endActionId: actionId }
  await db.enrollment.updateMany({ where: { membershipId }, data: end })
  // The mark of a mistake is not an end of the membership: only its subjects end
  await db.classMembership.update({ where: { id: membershipId }, data: kind === 'MISTAKE' ? { mistakeActionId: actionId } : end })
}
