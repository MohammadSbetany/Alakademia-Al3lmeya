import { randomUUID } from 'node:crypto'
import type { ExamQuestionState, Prisma, Role } from '@/generated/prisma/client'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { newKeys, questionKeys, store, type Content } from '@/lib/question-bank'
import type { SaveOutcome } from '@/lib/question-bank/outcome'
import { codes, klass, member, subject, user, year } from '../academics/world'
import { ownerDb } from '../setup/owner-db'

// Creates rows directly, without the operations. Every test file has its own empty database.

/** T('11-10T09:00') is a moment in UTC in the first semester of 2026 */
export const T = (text: string) => new Date(`2026-${text}:00Z`)

/** A user whose clock stands still */
export const as = (id: string, role: Role, now: Date): ChangeContext => ({
  actor: { id, role },
  ipAddress: '10.0.0.1',
  clock: () => now,
})

const BEFORE = T('09-01T08:00')
let count = 0
let yearId: string | undefined

export type School = {
  admin: string
  teacher: string
  students: string[]
  classId: string
  subjectId: string
  offeringId: string
  midterm: string
  final: string
}

/** A subject of its own with one offering in semester 1 of 2026, its teacher, its students and its two official exams */
export async function school(students = 2): Promise<School> {
  yearId ??= await year(2026)
  const [admin, teacher] = [await user('ADMIN'), await user('TEACHER')]
  const name = `مادة ${(count += 1)}`
  const c = await klass(yearId, 1, [`${name}@1`])
  const [offeringId] = c.all
  await db.teacherAssignment.create({
    data: { offeringId, teacherId: teacher, startedOn: new Date('2026-09-01'), startedById: admin },
  })
  const ids: string[] = []
  for (let i = 0; i < students; i++) {
    ids.push(await user('STUDENT'))
    await member(ids[i], c, c.all, '2026-09-01')
  }
  return {
    admin, teacher, offeringId, students: ids, classId: c.id, subjectId: await subject(name),
    midterm: await newExam(offeringId, { type: 'MIDTERM', percentage: 40 }),
    final: await newExam(offeringId, { type: 'FINAL', percentage: 40 }),
  }
}

/** One more student in the class of the school */
export async function newStudent(s: School, leftOn?: string): Promise<string> {
  const id = await user('STUDENT')
  await member(id, { id: s.classId, name: '', o: {}, all: [] }, [s.offeringId], '2026-09-01', { leftOn })
  return id
}

type ExamData = Partial<Omit<Prisma.ExamUncheckedCreateInput, 'offeringId'>>

/** A draft without dates */
export async function newExam(offeringId: string, data: ExamData = {}): Promise<string> {
  const type = data.type ?? 'DEMO'
  const name = type === 'MIDTERM' || type === 'FINAL' ? null : `امتحان ${(count += 1)}`
  const { id } = await db.exam.create({ data: { type, name, percentage: 0, createdAt: BEFORE, ...data, offeringId } })
  return id
}

/** November 10, 09:00 to 12:00 UTC */
export const NOVEMBER = { startsAt: T('11-10T09:00'), endsAt: T('11-10T12:00'), durationMinutes: 60 }

/** Published on November 1 */
export async function publish(examId: string, data: Prisma.ExamUncheckedUpdateInput = {}): Promise<void> {
  await db.exam.update({ where: { id: examId }, data: { ...NOVEMBER, publishedAt: T('11-01T08:00'), ...data } })
}

/** The four options are different for each text */
export const content = (text = `سؤال ${(count += 1)}`, extra: Partial<Content> = {}): Content => ({
  text, options: ['أول', 'ثان', 'ثالث', 'رابع'].map((option) => `${option} ${text}`), correct: 1, difficulty: 'MEDIUM', ...extra,
})

type Added = Partial<Pick<Prisma.QuestionUncheckedCreateInput, 'id' | 'hiddenAt' | 'createdAt'>>

/** A question of the bank with its first version */
export async function newQuestion(s: Pick<School, 'subjectId' | 'admin'>, c = content(), data: Added = {}): Promise<string> {
  const id = data.id ?? randomUUID()
  await db.$transaction([
    db.question.create({
      data: { createdAt: BEFORE, ...data, id, subjectId: s.subjectId, version: 1, addedById: s.admin, ...questionKeys(c) },
    }),
    ...versionRows(id, 1, c, s.admin),
  ])
  return id
}

/** Many at once, because one after the other is too slow on a busy computer */
export async function newQuestions(s: Pick<School, 'subjectId' | 'admin'>, number: number): Promise<string[]> {
  const all = Array.from({ length: number }, () => ({ id: randomUUID(), c: content() }))
  const versions = all.map(({ id, c }) => ({ id, keys: questionKeys(c), ...store(c, newKeys()) }))
  await db.$transaction([
    db.question.createMany({
      data: versions.map(({ id, keys }) => ({ id, subjectId: s.subjectId, version: 1, addedById: s.admin, createdAt: BEFORE, ...keys })),
    }),
    db.questionVersion.createMany({
      data: versions.map(({ id, keys: { exactKey, similarKey }, text, options, optionKeys }) => ({
        questionId: id, number: 1, text, options, optionKeys, exactKey, similarKey, savedById: s.admin, createdAt: BEFORE,
      })),
    }),
    db.answerKey.createMany({ data: versions.map(({ id, correctKey, difficulty }) => ({ questionId: id, number: 1, correctKey, difficulty })) }),
  ])
  return all.map(({ id }) => id)
}

/** Another version. With `onlyForExamId`, the bank keeps the one it has */
export async function newVersion(s: Pick<School, 'admin'>, questionId: string, c: Content, onlyForExamId?: string): Promise<number> {
  const number = 1 + (await db.questionVersion.count({ where: { questionId } }))
  await db.$transaction([
    ...versionRows(questionId, number, c, s.admin, onlyForExamId),
    ...(onlyForExamId ? [] : [db.question.update({ where: { id: questionId }, data: { version: number, ...questionKeys(c) } })]),
  ])
  return number
}

function versionRows(questionId: string, number: number, c: Content, savedById: string, onlyForExamId?: string) {
  const { correctKey, difficulty, ...texts } = store(c, newKeys())
  const { exactKey, similarKey } = questionKeys(c)
  return [
    db.questionVersion.create({
      data: { questionId, number, ...texts, exactKey, similarKey, savedById, onlyForExamId, createdAt: BEFORE },
    }),
    db.answerKey.create({ data: { questionId, number, correctKey, difficulty } }),
  ]
}

/** Puts the bank version of a question into an exam, behind the others. Returns the ID of the exam question */
export async function putIn(
  examId: string,
  questionId: string,
  { state = 'IN', points = 1 }: { state?: ExamQuestionState; points?: number | string } = {}
): Promise<string> {
  const { version } = await db.question.findUniqueOrThrow({ where: { id: questionId } })
  const position = 1 + (await db.examQuestion.count({ where: { examId } }))
  const { id } = await db.examQuestion.create({ data: { examId, questionId, version, position, points, state, addedAt: BEFORE } })
  return id
}

/** An exam that is published, with this many new questions. Returns their IDs in the bank */
export async function published(s: School, questions = 3, examId = s.midterm): Promise<string[]> {
  const ids: string[] = []
  for (let i = 0; i < questions; i++) {
    ids.push(await newQuestion(s))
    await putIn(examId, ids[i])
  }
  await publish(examId)
  return ids
}

export async function newMakeup(
  s: School,
  studentId: string,
  startsAt: Date,
  endsAt: Date,
  { examId = s.midterm, withdrawnAt }: { examId?: string; withdrawnAt?: Date } = {}
): Promise<string> {
  const data = { examId, studentId, startsAt, endsAt, withdrawnAt, createdById: s.admin, createdAt: BEFORE }
  return (await db.examMakeup.create({ data })).id
}

/** Undecided */
export async function newRequest(s: School, studentId: string, examId = s.midterm): Promise<string> {
  return (await db.makeupRequest.create({ data: { examId, studentId, reason: 'مرض', createdAt: BEFORE } })).id
}

/** An attempt on November 10 that started at 09:00 and runs until 10:00 */
export async function newAttempt(
  examId: string,
  studentId: string,
  data: Partial<Prisma.ExamAttemptUncheckedCreateInput> = {}
): Promise<string> {
  const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { studentId } })
  const questions = await db.examQuestion.findMany({ where: { examId, state: 'IN' }, orderBy: { position: 'asc' } })
  const startedAt = (data.startedAt as Date | undefined) ?? NOVEMBER.startsAt
  const { id } = await db.examAttempt.create({
    data: {
      examId, studentId, enrollmentId, startedAt, endsAt: T('11-10T10:00'), endsSetAt: startedAt,
      questionOrder: questions.map((q) => q.id), ...data,
    },
  })
  return id
}

/** This student started the exam, or this makeup exam */
export const starts = (examId: string, studentId: string, makeupId: string | null = null) =>
  newAttempt(examId, studentId, { makeupId })

/** For tests that share an exam: takes all attempts away, which the site itself can never do */
export const nobodyStarts = () => ownerDb.$transaction([
  ownerDb.$executeRaw`ALTER TABLE exam_attempts DISABLE TRIGGER refuse_delete`,
  ownerDb.$executeRaw`DELETE FROM exam_attempts`,
  ownerDb.$executeRaw`ALTER TABLE exam_attempts ENABLE TRIGGER refuse_delete`,
])

/** 'saved', the error, the codes of the warnings, or the reason of a twin. A teacher's warnings end with 'admin only' */
export function result(outcome: SaveOutcome<unknown>): string {
  if (outcome.success) return 'saved'
  if ('reason' in outcome) return outcome.reason
  return codes(outcome) + ('adminOnly' in outcome && outcome.adminOnly ? ' admin only' : '')
}
