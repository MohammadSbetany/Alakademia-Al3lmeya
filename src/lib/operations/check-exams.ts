import { db } from '@/lib/db'
import { readExamsNow } from '@/lib/db/queries/operations'

// Only for scripts/check-exams.ts, so index.ts does not export it. No name of an exam or a student is in a text

const HOUR = 60 * 60 * 1000
const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Hebron' })

export type ExamCheck = {
  /** Why no new version may start now */
  problems: string[]
  /** What to know when it starts anyway */
  warnings: string[]
}

/** Would a new version disturb an exam at this moment? (security-operations 8.3) */
export async function checkExams(now = new Date()): Promise<ExamCheck> {
  const exams = await readExamsNow(db, now, new Date(now.getTime() + HOUR))
  const problems: string[] = []
  if (exams.running > 0) {
    problems.push(`Students in a running exam: ${exams.running}. The last one ends at the latest on ${time.format(exams.runningUntil!)}.`)
  }
  if (exams.starting > 0) {
    problems.push(`Official exams that start within 60 minutes: ${exams.starting}. The first one starts on ${time.format(exams.firstStart!)}.`)
  }
  const warnings = exams.open > 0
    ? [`Exams that a student can start at any moment: ${exams.open}. The last one closes on ${time.format(exams.openUntil!)}.`]
    : []
  return { problems, warnings }
}
