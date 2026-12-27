import { db } from '@/lib/db'
import { getReadyExam, type ExamView } from '@/lib/ready-results'
import { NOW } from '../../grades/world'

/** The names of a message, without their numbers */
export const namesIn = (message: string | null | undefined): string[] =>
  (message ?? '').split('\n').flatMap((line) => /^\u200F\d+\. (.*)$/.exec(line)?.slice(1) ?? [])

export async function viewOf(examId: string, now = NOW): Promise<ExamView> {
  const view = await getReadyExam(examId, undefined, now)
  if (typeof view === 'string') throw new Error(view)
  return view
}
export async function classOf(examId: string, classId: string, now = NOW) {
  const found = (await viewOf(examId, now)).classes.find((c) => c.id === classId)
  if (!found) throw new Error('no such class')
  return found
}
export const namesOf = async (examId: string, classId: string, now = NOW) => namesIn((await classOf(examId, classId, now)).message)

export const rename = (id: string, fullName: string) => db.user.update({ where: { id }, data: { fullName } })
