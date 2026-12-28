import { db } from '@/lib/db'
import { createPractice } from '@/lib/practice'
import { savePractice } from '@/lib/practice/operations'
import { reportQuestion } from '@/lib/practice/report-question'
import { setReportsClosed } from '@/lib/practice/reports'
import type { Person } from './people'
import { as, done, minutesAfter, seedId, SeedError, type World } from './tools'

const COUNT = 10
const DAY_LIMIT = 50

/** Null: an earlier run made it */
async function practice(student: Person, subjectId: string, key: string, createdAt: Date): Promise<string | null> {
  const id = seedId('practice', key)
  if (await db.practiceExam.findUnique({ where: { id }, select: { id: true } })) return null
  const created = await done(() => createPractice(as(student, createdAt), DAY_LIMIT, { id, subjectId, count: COUNT, ends: null }))
  // The student has started one by hand, or someone has hidden most of the questions
  if ('ask' in created) throw new SeedError(`practice.${created.ask}`)
  return id
}

/** Answers the first questions. The first `right` answers are right */
async function answer(student: Person, id: string, moment: Date, wanted: { answered: number; right: number; submit: boolean }): Promise<void> {
  const questions = await db.practiceQuestion.findMany({
    where: { practiceExamId: id, place: { lte: wanted.answered } }, orderBy: { place: 'asc' },
    select: { place: true, questionVersion: { select: { answerKey: { select: { correctKey: true } } } } },
  })
  const answers = questions.map(({ place, questionVersion }): [number, number] => {
    const key = questionVersion.answerKey!.correctKey
    return [place, place <= wanted.right ? key : (key % 4) + 1]
  })
  await done(() => savePractice(as(student, moment), { id, answers, submit: wanted.submit }))
}

/** In التفسير. In الفقه the running midterm closes practice, so nobody has a practice exam there */
export async function seedPractice({ now, people, tafsir: { subjectId } }: World): Promise<void> {
  const { admin, first, second } = people
  const ago = (minutes: number) => minutesAfter(now, -minutes)

  const closed = await practice(second, subjectId, 'closed-report', ago(100))
  if (closed) {
    await answer(second, closed, ago(90), { answered: 10, right: 9, submit: true })
    await done(() => reportQuestion(as(second, ago(85)), { practiceExamId: closed, place: 10, text: 'أظن أن الإجابة الصحيحة غير دقيقة' }))
    const reports = await db.questionReport.findMany({ where: { studentId: second.id, createdAt: ago(85) } })
    const [{ questionId }] = reports
    await done(() => setReportsClosed(as(admin, ago(80)), { questionId, reportIds: reports.map(({ id }) => id), closed: true }))
  }

  const submitted = await practice(first, subjectId, 'submitted', ago(70))
  if (submitted) {
    await answer(first, submitted, ago(60), { answered: 9, right: 7, submit: true })
    await done(() => reportQuestion(as(first, ago(55)), { practiceExamId: submitted, place: 8, text: 'نص السؤال غير واضح' }))
  }

  const unfinished = await practice(first, subjectId, 'unfinished', ago(20))
  if (unfinished) await answer(first, unfinished, ago(15), { answered: 4, right: 3, submit: false })
}
