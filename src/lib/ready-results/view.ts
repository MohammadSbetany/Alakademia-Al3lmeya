import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Prisma } from '@/generated/prisma/client'
import type { Semester } from '@/generated/prisma/enums'
import { changeInput, hebronDay, yearName, type ClassSummary } from '@/lib/academics'
import { db } from '@/lib/db'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import {
  answerVersions, changesOfMovedGrades, countReady, findAnswers, findReady, findReadyClasses, findReadyStudents, gradeKey, isMidtermOrFinal,
  lastGradeChanges, readyChoices, type OfferingClass, type ReadyClass, type ReadyExam, type ReadyFilter, type ReadyType,
} from '@/lib/db/queries/ready-results'
import type { EnrollmentFact } from '@/lib/grades'
import { messages } from '@/lib/i18n'
import { normalizeName } from '@/lib/security/normalize'
import { answersData, type AnswersData, type AnswersFacts } from './answers'
import { countedGrade, hasFullMarks } from './full-marks'
import { fullMarksMessage } from './message'

// What the pages and routes of the ready results show. Only for admin: each caller checks the role first (6.1)

type Tx = Prisma.TransactionClient
const PAGE_SIZE = 20

export type ClassView = ClassSummary & {
  /** Null: nobody has full marks (3.4) */
  message: string | null
  /** 5.4: when a grade of this class changed last, after the release */
  changedAt: Date | null
}
export type ExamView = {
  id: string; type: ReadyType; subject: string; semester: Semester; year: string
  /** 1.8 */
  openMakeups: number
  /** 5.5: only after the release */
  correctedAt: Date | null
  classes: ClassView[]
  /** The same mark means the same PDF. The page loads the file again only when it changes */
  answersMark: string
  /** Changes with everything that the page shows about this exam (5.3) */
  mark: string
}

/** One state of the data for everything (5.2), also while grades are being changed. The database itself refuses a change (5.7) */
const oneState = <T>(read: (tx: Tx) => Promise<T>): Promise<T> =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`
    return read(tx)
  }, { isolationLevel: 'RepeatableRead', timeout: 20_000 })

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 22)
const arabic = new Intl.Collator('ar')
const latest = (moments: (Date | null | undefined)[]) =>
  moments.reduce<Date | null>((last, at) => (at && (!last || at > last) ? at : last), null)
const summary = (c: ReadyClass): ClassSummary =>
  ({ id: c.id, name: c.name, studyYear: c.studyYear, year: { id: c.yearId, name: yearName(c) } })
/** 4.1: the PDF names the classes of the offering, not the one of a single student */
const servedNames = (classes: OfferingClass[]) => classes.filter((c) => c.serves).map((c) => c.name)

/** Everything about these exams, with all their classes or with one */
async function viewsOf(tx: Tx, exams: ReadyExam[], classId: string | null, now: Date): Promise<ExamView[]> {
  if (exams.length === 0) return []
  const examIds = exams.map((exam) => exam.id)
  const offeringIds = [...new Set(exams.map((exam) => exam.offeringId))]
  const classes = await findReadyClasses(tx, offeringIds)
  // 2.9. The ID only keeps the order of two students with the same name
  const students = (await findReadyStudents(tx, offeringIds, classId))
    .sort((a, b) => arabic.compare(a.name, b.name) || (a.enrollmentId < b.enrollmentId ? -1 : 1))
  const enrollmentIds = students.map((student) => student.enrollmentId)
  const facts = new Map((await loadFacts(tx, enrollmentIds, now)).map((fact) => [fact.id, fact]))
  const changes = await lastGradeChanges(tx, examIds, enrollmentIds)
  const movedChanges = await changesOfMovedGrades(tx, exams, [...facts.values()], now)
  const versions = await answerVersions(tx, examIds)

  /** The students of a class that takes the offering, with their grades */
  const groups = Map.groupBy(students, (student) => `${student.offeringId} ${student.classId}`)
  const studentsOf = (offeringId: string, id: string) =>
    (groups.get(`${offeringId} ${id}`) ?? []).map(({ name, enrollmentId }) => ({ name, fact: facts.get(enrollmentId)! }))

  /** 5.4: when the grade of this student changed last after the release */
  function changeOf(exam: ReadyExam, corrected: Date | null, fact: EnrollmentFact): Date | null {
    const source = countedGrade(fact, exam.id)?.source
    const key = gradeKey(exam.id, fact.id)
    const changed = [changes.get(key), source === 'MOVED' ? movedChanges.get(key) : null]
      .filter((at) => at && at > exam.releasedAt && at <= now)
    return latest([...changed, source === 'RESULT' ? corrected : null])
  }

  return exams.map((exam) => {
    const all = classes.filter((c) => c.offeringId === exam.offeringId)
    const shown = classId ? all.filter((c) => c.id === classId) : all
    const correctedAt = exam.correctedAt && exam.correctedAt > exam.releasedAt ? exam.correctedAt : null
    const year = yearName(exam)
    const view = {
      id: exam.id, type: exam.type, subject: exam.subject, semester: exam.semester, year, openMakeups: exam.openMakeups, correctedAt,
      classes: shown.map((c): ClassView => {
        const own = studentsOf(exam.offeringId, c.id)
        const names = own.filter(({ fact }) => hasFullMarks(fact, exam.id)).map(({ name }) => name)
        const text = { className: c.name, subject: exam.subject, exam: messages.exams.type[exam.type], names }
        return {
          ...summary(c),
          message: names.length > 0 ? fullMarksMessage(text, messages.readyResults.message) : null,
          changedAt: latest(own.map(({ fact }) => changeOf(exam, correctedAt, fact))),
        }
      }),
      answersMark: hash([exam.subject, exam.type, exam.semester, year, exam.shuffled, servedNames(all), versions.get(exam.id)]),
    }
    return { ...view, mark: hash(view) }
  })
}

const oneOf = <S extends z.ZodType>(schema: S) => schema.optional().catch(undefined)
const readyQuery = z.object({
  class: oneOf(changeInput.id), subject: oneOf(changeInput.id), exam: oneOf(z.enum(['MIDTERM', 'FINAL'])),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
})
export type ReadyQuery = z.infer<typeof readyQuery>

export type ReadyPage = {
  filter: ReadyQuery; exams: ExamView[]; page: number; pages: number
  /** 1.5: there is no ready exam at all, or only none for this filter */
  empty: 'NONE' | 'FILTER' | null
  choices: { classes: ClassSummary[]; subjects: { id: string; name: string }[] }
}

/** The list of Requirement 1. `raw`: the parameters of the address. A wrong one is ignored */
export function getReadyResults(raw: unknown, now = new Date()): Promise<ReadyPage> {
  const filter = readyQuery.parse(raw)
  const where: ReadyFilter = { classId: filter.class, subjectId: filter.subject, type: filter.exam }
  return oneState(async (tx) => {
    const total = await countReady(tx, where, now)
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
    const page = Math.min(filter.page, pages)
    const exams = await findReady(tx, where, now, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE })
    const { classes, subjects } = await readyChoices(tx, now)
    return {
      filter, page, pages, exams: await viewsOf(tx, exams, filter.class ?? null, now),
      empty: total > 0 ? null : subjects.length === 0 ? 'NONE' : 'FILTER',
      choices: { classes: classes.map(summary), subjects },
    }
  })
}

/** 6.5: why there is nothing to show */
export type Refusal = 'NOT_READY' | 'NOT_FOUND'
const refusal = async (tx: Tx, examId: string): Promise<Refusal> =>
  (await isMidtermOrFinal(tx, examId)) ? 'NOT_READY' : 'NOT_FOUND'

/** One exam, with all its classes or with one of them */
export async function getReadyExam(examId: unknown, classId: unknown, now = new Date()): Promise<ExamView | Refusal> {
  const input = z.object({ examId: changeInput.id, classId: changeInput.id.optional() }).safeParse({ examId, classId })
  if (!input.success) return 'NOT_FOUND'
  const { data } = input
  return oneState(async (tx) => {
    const exams = await findReady(tx, {}, now, { examIds: [data.examId] })
    if (exams.length === 0) return refusal(tx, data.examId)
    const [view] = await viewsOf(tx, exams, data.classId ?? null, now)
    return data.classId && view.classes.length === 0 ? 'NOT_FOUND' : view
  })
}

/** 5.3: the marks of the exams that a page shows, with the class of its filter. An exam that is not ready any more is missing */
export function getMarks(examIds: string[], classId: string | null, now = new Date()): Promise<Record<string, string>> {
  return oneState(async (tx) => {
    const exams = await findReady(tx, {}, now, { examIds })
    return Object.fromEntries((await viewsOf(tx, exams, classId, now)).map((view) => [view.id, view.mark]))
  })
}

export type Answers = { data: AnswersData; subject: string; type: ReadyType; year: string }

/** Everything for the PDF, from one state of the data (5.2). The caller makes the file after this, outside the transaction */
export async function getAnswers(examId: unknown, now = new Date()): Promise<Answers | Refusal> {
  const input = changeInput.id.safeParse(examId)
  if (!input.success) return 'NOT_FOUND'
  const id = input.data
  return oneState(async (tx) => {
    const [exam] = await findReady(tx, {}, now, { examIds: [id] })
    if (!exam) return refusal(tx, id)
    const classes = servedNames(await findReadyClasses(tx, [exam.offeringId]))
    const questions = await findAnswers(tx, id, now)

    const { pdf } = messages.readyResults
    const type = messages.exams.type[exam.type]
    const year = yearName(exam)
    const facts: AnswersFacts['facts'] = [[pdf.subject, normalizeName(exam.subject)]]
    // The invisible marks keep each name, and the two years, in their own order. Without a class there is no such line
    const names = classes.map((name) => `\u2068${normalizeName(name)}\u2069`)
    if (names.length > 0) facts.push([pdf.classes, names.join(messages.ui.listSeparator)])
    facts.push([pdf.semester, messages.academics.semester[exam.semester]], [pdf.year, `\u2066${year}\u2069`])

    const data = answersData(
      { title: `${pdf.answers} ${type}`, facts, note: exam.shuffled ? pdf.shuffled : null, day: hebronDay(now), questions },
      {
        academy: messages.app.name, correct: `${pdf.correct}:`, page: pdf.page,
        letters: Object.values(messages.examTaking.letters),
      },
    )
    return { data, subject: exam.subject, type: exam.type, year }
  })
}
