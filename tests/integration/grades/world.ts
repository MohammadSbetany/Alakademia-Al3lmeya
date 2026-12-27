import { randomUUID } from 'node:crypto'
import { transferStudent, type ChangeContext } from '@/lib/academics'
import { undoMembership } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { ACTIVITIES, exactText, hundredths, subjectGrade, type EnrollmentFact } from '@/lib/grades'
import { at, insist, klass, member, saved, user, year, type TestClass } from '../academics/world'
import { newAttempt, newExam, newQuestion, publish, putIn } from '../exams/world'

// A class with grades. Creates rows directly, for what the operations of later tasks do. Every test file has its own empty database

/** All exams of the school are over and released */
export const NOW = new Date('2027-06-20T09:00:00Z')
const START = '2026-09-01'
/** Midterm and final of each semester */
const DAYS = { 1: ['2026-11-10', '2027-01-10'], 2: ['2027-04-10', '2027-06-10'] } as const

const years = new Map<number, Promise<string>>()
const yearOf = (start: number) => years.get(start) ?? years.set(start, year(start)).get(start)!

export type Exams = { midterm: string; final: string }
export type Student = { id: string; membershipId: string; /** By the key of the subject, for example 'a@1' */ e: Record<string, string> }
export type School = {
  admin: string; teacher: string; yearId: string
  /** Another school with the same tag has the same subjects, with its own offerings */
  tag: number
  c: TestClass
  /** By the key of the subject */
  exams: Record<string, Exams>
  students: Student[]
}
let count = 0

/** Year 1 with these subjects, `subject@semester`. Each exam has two questions with 10 points. 40, 40 and 20% */
export async function gradeSchool(students = 1, keys = ['a@1'], { studyYear = 1, start = 2026, tag = (count += 1) } = {}): Promise<School> {
  const [admin, teacher, yearId] = [await user('ADMIN'), await user('TEACHER'), await yearOf(start)]
  const c = await klass(yearId, studyYear, keys.map((key) => `${tag}${key}`))
  c.o = Object.fromEntries(keys.map((key) => [key, c.o[`${tag}${key}`]]))
  const exams: School['exams'] = {}
  for (const key of keys) {
    const [first, second] = DAYS[key.endsWith('@1') ? 1 : 2]
    await db.teacherAssignment.create({
      data: { offeringId: c.o[key], teacherId: teacher, startedOn: new Date(START), startedById: admin },
    })
    exams[key] = {
      midterm: await gradeExam({ admin, offeringId: c.o[key] }, 'MIDTERM', '40', first),
      final: await gradeExam({ admin, offeringId: c.o[key] }, 'FINAL', '40', second),
    }
  }
  const school: School = { admin, teacher, yearId, tag, c, exams, students: [] }
  for (let i = 0; i < students; i++) school.students.push(await gradeStudent(school))
  return school
}

export async function gradeStudent({ c }: Pick<School, 'c'>, keys = Object.keys(c.o), startedOn = START): Promise<Student> {
  const id = await user('STUDENT')
  const { id: membershipId, enrollments } = await member(id, c, keys.map((key) => c.o[key]), startedOn)
  return { id, membershipId, e: Object.fromEntries(keys.map((key) => [key, enrollments[c.o[key]]])) }
}

/** Two questions with 10 points each. On this day from 09:00 to 12:00 UTC, so the results are out one day later */
export async function gradeExam(
  { admin, offeringId }: { admin: string; offeringId: string },
  type: 'MIDTERM' | 'FINAL' | 'ADDITIONAL' | 'DEMO',
  percentage: string,
  day: string
): Promise<string> {
  const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: offeringId } })
  const id = await newExam(offeringId, { type, percentage })
  for (let i = 0; i < 2; i++) await putIn(id, await newQuestion({ subjectId, admin }), { points: 10 })
  await publish(id, { startsAt: new Date(`${day}T09:00:00Z`), endsAt: new Date(`${day}T12:00:00Z`), publishedAt: new Date(START) })
  return id
}

export const newMakeup = async ({ admin }: Pick<School, 'admin'>, studentId: string, examId: string, from: string, to: string) =>
  (await db.examMakeup.create({
    data: { examId, studentId, startsAt: new Date(from), endsAt: new Date(to), createdById: admin, createdAt: new Date(START) },
  })).id

/** Took the exam: 0, 10 or 20 of 20 points. `makeup` is a makeup exam with its start */
export async function sit(studentId: string, examId: string, points: 0 | 10 | 20, makeup?: { id: string; at: Date }): Promise<string> {
  const { startsAt, offeringId } = await db.exam.findUniqueOrThrow({ where: { id: examId } })
  const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { studentId, offeringId } })
  const startedAt = makeup?.at ?? startsAt!
  const endsAt = new Date(startedAt.getTime() + 3_600_000)
  const attemptId = await newAttempt(examId, studentId, { enrollmentId, makeupId: makeup?.id, startedAt, endsAt })
  const rows = await db.examQuestion.findMany({
    where: { examId, state: 'IN' }, orderBy: { position: 'asc' }, include: { questionVersion: { include: { answerKey: true } } },
  })
  await db.examAnswer.createMany({
    data: rows.map(({ id: questionId, questionVersion }, i) => {
      const { correctKey } = questionVersion.answerKey!
      return {
        attemptId, questionId, examId, optionKey: i * 10 < points ? correctKey : (correctKey % 4) + 1, page: 1, place: i + 1, savedAt: startedAt,
      }
    }),
  })
  return attemptId
}

/** An activities or admin grade, as the operations save it. Null takes it away */
export async function enter(
  s: Pick<School, 'admin'>, enrollmentId: string, part: string, value: string | null, outOf = part === ACTIVITIES ? '20' : '40'
): Promise<void> {
  const { offeringId } = await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } })
  const examId = part === ACTIVITIES ? null : part
  const number = 1 + (await db.enteredGrade.count({ where: { enrollmentId, examId } }))
  await db.enteredGrade.create({ data: { enrollmentId, offeringId, examId, number, value, outOf, savedById: s.admin, savedAt: NOW } })
}

/** Both exams and the activities of one subject */
export async function fill(s: School, student: Student, key: string, midterm: 0 | 10 | 20, final: 0 | 10 | 20, activities: string): Promise<void> {
  await sit(student.id, s.exams[key].midterm, midterm)
  await sit(student.id, s.exams[key].final, final)
  await enter(s, student.e[key], ACTIVITIES, activities)
}

/** Pages and Server Actions use the real clock, and this world is in the future. So its exams move back one year, before the first attempt */
export async function past({ c }: Pick<School, 'c'>): Promise<void> {
  const back = (day: Date | null) => new Date(day!.getTime() - 365 * 86_400_000)
  for (const { id, startsAt, endsAt } of await db.exam.findMany({ where: { offeringId: { in: c.all } } })) {
    await db.exam.update({ where: { id }, data: { startsAt: back(startsAt), endsAt: back(endsAt) } })
  }
}

/** A release, with the points that count from now on (3.7) */
export async function release(s: Pick<School, 'admin'>, enrollmentId: string, now = NOW): Promise<void> {
  const [fact] = await loadFacts(db, [enrollmentId], now)
  const rows = subjectGrade(fact).parts.filter((p) => p.grade && p.exam && p.percentage.n > 0n && p.grade.source !== 'ADMIN')
  for (const { exam, grade } of rows) {
    const { attemptId, movedFromId, points, total } = grade!
    const number = 1 + (await db.examResultDecision.count({ where: { enrollmentId, examId: exam!.id } }))
    await db.examResultDecision.create({
      data: {
        enrollmentId, offeringId: fact.offering.id, examId: exam!.id, number, kind: 'USED', attemptId, movedFromId,
        points: hundredths(points), total: hundredths(total), decidedById: s.admin, decidedAt: now,
      },
    })
  }
  await db.gradeRelease.create({ data: { id: randomUUID(), enrollmentId, releasedAt: now, releasedById: s.admin } })
}

/** The real transfer of spec 2, with all warnings. Returns the student in the new class. `keys` are the subjects of the new class */
export async function transfer(s: School, student: Student, to: School, day: string, keys = Object.keys(to.c.o)): Promise<Student> {
  const input = { membershipId: student.membershipId, classId: to.c.id, offeringIds: keys.map((key) => to.c.o[key]), date: day }
  const { membershipId } = await saved(insist((confirmed) => transferStudent(at(s.admin, day), { ...input, confirmed })))
  const rows = await db.enrollment.findMany({ where: { membershipId } })
  const e = keys.map((key) => [key, rows.find((row) => row.offeringId === to.c.o[key])!.id])
  return { id: student.id, membershipId, e: Object.fromEntries(e) }
}

/** Opens the membership again, so the transfer is undone */
export const undoTransfer = (s: School, student: Student, day: string) =>
  saved(insist((confirmed) => undoMembership(at(s.admin, day), { membershipId: student.membershipId, confirmed })))

export const asTeacher = (id: string, now = NOW): ChangeContext => ({ actor: { id, role: 'TEACHER' }, ipAddress: null, clock: () => now })
export const asAdmin = (id: string, now = NOW): ChangeContext => ({ actor: { id, role: 'ADMIN' }, ipAddress: null, clock: () => now })

/** For example 'RESULT 10/20, NO GRADE, ACTIVITIES 17.5/20': midterm, final, additional ones, activities */
export const partsText = (fact: EnrollmentFact) => subjectGrade(fact).parts
  .map(({ grade }) => (grade ? `${grade.source} ${exactText(hundredths(grade.points))}/${hundredths(grade.total)}` : 'NO GRADE')).join(', ')
export const factOf = async (enrollmentId: string, now = NOW) => (await loadFacts(db, [enrollmentId], now))[0]
export const parts = async (enrollmentId: string, now = NOW) => partsText(await factOf(enrollmentId, now))
