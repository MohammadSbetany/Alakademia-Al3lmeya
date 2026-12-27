import { newQuestion, type School } from '../exams/world'

export const HOUR = 3_600_000

export async function bank(s: Pick<School, 'subjectId' | 'admin'>, questions: number): Promise<string[]> {
  const ids: string[] = []
  for (let i = 0; i < questions; i++) ids.push(await newQuestion(s))
  return ids
}
