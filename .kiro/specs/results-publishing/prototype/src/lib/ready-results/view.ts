import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Prisma } from '@/generated/prisma/client'
import { changeInput, type ClassSummary } from '@/lib/academics'
import { hebronDay } from '@/lib/academics/calendar'
import { yearName } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import {
  answerVersions, changesOfMovedGrades, countReady, findAnswers, findReady, findReadyClasses, findReadyStudents, isMidtermOrFinal, lastGradeChanges, readyChoices,
  type ReadyClass, type ReadyExam, type ReadyFilter, type ReadyType,
} from '@/lib/db/queries/ready-results'
import { messages } from '@/lib/i18n'
import { answersData, type AnswersData } from './answers'
import { countedGrade, hasFullMarks } from './full-marks'
import { fullMarksMessage } from './message'

type Tx = Prisma.TransactionClient
const PAGE_SIZE = 20
const texts = messages.readyResults

export type ClassView = ClassSummary & { /** Null: nobody has full marks (3.4) */ message: string | null; changedAt: Date | null }
export type ExamView = {
  id: string; type: ReadyType; subject: string; semester: 'FIRST' | 'SECOND'; year: string; openMakeups: number; correctedAt: Date | null
  classes: ClassView[]
  /** The same mark means the same PDF. The page loads the file again only when it changes */
  answersMark: string
  /** Changes with everything that the page shows about this exam (5.3) */
  mark: string
}

/** One state of the data for everything (5.2), also while grades are being changed. Reads only (5.7) */
const oneState = <T>(read: (tx: Tx) => Promise<T>) => db.$transaction(async (tx) => {
  await tx.$executeRaw`SET TRANSACTION READ ONLY` // The database itself refuses a change
  return read(tx)
}, { isolationLevel: 'RepeatableRead', timeout: 20_000 })
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 22)
const collator = new Intl.Collator('ar')
const later = (a: Date | null, b: Date | null) => (a && (!b || a > b) ? a : b)

async function viewsOf(tx: Tx, exams: ReadyExam[], classId: string | null, now: Date): Promise<ExamView[]> {
  if (exams.length === 0) return []
  const offeringIds = [...new Set(exams.map((e) => e.offeringId))], ids = exams.map((e) => e.id)
  const classes = await findReadyClasses(tx, offeringIds)
  const students = (await findReadyStudents(tx, offeringIds, classId)).sort((a, b) => collator.compare(a.name, b.name) || a.enrollmentId.localeCompare(b.enrollmentId))
  const facts = new Map((await loadFacts(tx, students.map((s) => s.enrollmentId), now)).map((f) => [f.id, f]))
  const changes = await lastGradeChanges(tx, ids, students.map((s) => s.enrollmentId))
  const moved = await changesOfMovedGrades(tx, exams, [...facts.values()], now)
  const versions = await answerVersions(tx, ids)
  const studentsOf = Map.groupBy(students, (s) => `${s.offeringId} ${s.classId}`)

  return exams.map((exam) => {
    const corrected = exam.correctedAt && exam.correctedAt > exam.releasedAt ? exam.correctedAt : null
    const all = classes.filter((c) => c.offeringId === exam.offeringId), examName = messages.exams.type[exam.type]
    const view = {
      id: exam.id, type: exam.type, subject: exam.subject, semester: exam.semester, year: yearName(exam), openMakeups: exam.openMakeups, correctedAt: corrected,
      classes: all.filter((c) => !classId || c.id === classId).map((c): ClassView => {
        const mine = studentsOf.get(`${exam.offeringId} ${c.id}`) ?? []
        const names = mine.filter((s) => hasFullMarks(facts.get(s.enrollmentId)!, exam.id)).map((s) => s.name)
        let changedAt: Date | null = null
        for (const s of mine) {
          const at = changes.get(`${exam.id} ${s.enrollmentId}`)
          if (at && at > exam.releasedAt && at <= now) changedAt = later(at, changedAt)
          const { source } = countedGrade(facts.get(s.enrollmentId)!, exam.id) ?? {}
          if (corrected && source === 'RESULT') changedAt = later(corrected, changedAt)
          const old = source === 'MOVED' && moved.get(`${exam.id} ${s.enrollmentId}`)
          if (old && old > exam.releasedAt && old <= now) changedAt = later(old, changedAt)
        }
        return {
          ...summary(c), changedAt,
          message: names.length > 0 ? fullMarksMessage({ className: c.name, subject: exam.subject, exam: examName, names }, texts.message) : null,
        }
      }),
      answersMark: hash([exam.subject, exam.type, exam.semester, yearName(exam), exam.shuffled, namesOf(all), versions.get(exam.id)]),
    }
    return { ...view, mark: hash(view) }
  })
}
const summary = (c: Omit<ReadyClass, 'offeringId' | 'serves'>): ClassSummary => ({ id: c.id, name: c.name, studyYear: c.studyYear, year: { id: c.yearId, name: yearName(c) } })
/** 4.1: the classes of the offering */
const namesOf = (classes: ReadyClass[]) => classes.filter((c) => c.serves).map((c) => c.name)

// ---------------------------------------------------------------- The page

const oneOf = <S extends z.ZodType>(schema: S) => schema.optional().catch(undefined)
const query = z.object({ class: oneOf(changeInput.id), subject: oneOf(changeInput.id), exam: oneOf(z.enum(['MIDTERM', 'FINAL'])), page: z.coerce.number().int().min(1).max(100_000).catch(1) })
export type ReadyQuery = z.infer<typeof query>

export type ReadyPage = {
  filter: ReadyQuery; exams: ExamView[]; page: number; pages: number
  /** 1.5: there is no ready exam at all, or only none for this filter */
  empty: 'NONE' | 'FILTER' | null
  choices: { classes: ClassSummary[]; subjects: { id: string; name: string }[] }
}

/** Requirement 1. Only for admin: the page checks the role first */
export function getReadyResults(raw: unknown, now = new Date()): Promise<ReadyPage> {
  const filter = query.parse(raw), where: ReadyFilter = { classId: filter.class, subjectId: filter.subject, type: filter.exam }
  return oneState(async (tx) => {
    const total = await countReady(tx, where, now), pages = Math.max(1, Math.ceil(total / PAGE_SIZE)), page = Math.min(filter.page, pages)
    const exams = await findReady(tx, where, now, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE })
    const choices = await readyChoices(tx, now)
    return {
      filter, page, pages, exams: await viewsOf(tx, exams, filter.class ?? null, now),
      empty: total > 0 ? null : choices.subjects.length === 0 ? 'NONE' : 'FILTER',
      choices: { classes: choices.classes.map(summary), subjects: choices.subjects },
    }
  })
}

/** 6.5: why there is nothing to show */
export type Refusal = 'NOT_READY' | 'NOT_FOUND'
const refusal = async (tx: Tx, examId: string): Promise<Refusal> => ((await isMidtermOrFinal(tx, examId)) ? 'NOT_READY' : 'NOT_FOUND')

/** One exam, with all its classes or with one */
export async function getReadyExam(examId: unknown, classId: unknown, now = new Date()): Promise<ExamView | Refusal> {
  const input = z.object({ examId: changeInput.id, classId: changeInput.id.optional() }).safeParse({ examId, classId })
  if (!input.success) return 'NOT_FOUND'
  return oneState(async (tx) => {
    const exams = await findReady(tx, {}, now, { examIds: [input.data.examId] })
    if (exams.length === 0) return refusal(tx, input.data.examId)
    const [view] = await viewsOf(tx, exams, input.data.classId ?? null, now)
    return view.classes.length === 0 && input.data.classId ? 'NOT_FOUND' : view
  })
}

/** 5.3: the marks of the exams that a page shows. An exam that is not ready any more is missing */
export function getMarks(examIds: string[], classId: string | null, now = new Date()): Promise<Record<string, string>> {
  return oneState(async (tx) => Object.fromEntries((await viewsOf(tx, await findReady(tx, {}, now, { examIds }), classId, now)).map((v) => [v.id, v.mark])))
}

/** Everything for the PDF, from one state of the data. The caller makes the file after this, outside the transaction */
export async function getAnswers(examId: unknown, now = new Date()): Promise<{ data: AnswersData; subject: string; type: ReadyType; year: string } | Refusal> {
  const id = changeInput.id.safeParse(examId)
  if (!id.success) return 'NOT_FOUND'
  return oneState(async (tx) => {
    const [exam] = await findReady(tx, {}, now, { examIds: [id.data] })
    if (!exam) return refusal(tx, id.data)
    const classes = await findReadyClasses(tx, [exam.offeringId]), served = namesOf(classes), year = yearName(exam), pdf = texts.pdf
    const data = answersData({
      title: `${pdf.answers} ${messages.exams.type[exam.type]}`,
      // An offering without a class any more has no such line. The marks keep each name and the two years in their order
      facts: [[pdf.subject, exam.subject], ...(served.length > 0 ? [[pdf.classes, served.map((name) => `\u2068${name}\u2069`).join(messages.ui.listSeparator)] satisfies [string, string]] : []), [pdf.semester, messages.academics.semester[exam.semester]], [pdf.year, `\u2066${year}\u2069`]],
      note: exam.shuffled ? pdf.shuffled : null, day: hebronDay(now), questions: await findAnswers(tx, exam.id, now),
    }, { academy: messages.app.name, correct: `${pdf.correct}:`, page: pdf.page, letters: Object.values(messages.examTaking.letters) })
    return { data, year, subject: exam.subject, type: exam.type }
  })
}
