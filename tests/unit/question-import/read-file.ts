import { expect } from 'vitest'
import { checkContent } from '@/lib/question-bank'
import { parseQuestions, readDocx, type FileItem, type FileQuestion } from '@/lib/question-import'
import { makeDocx, type Parts } from './make-docx'

export const read = async (body: string, extra: Parts = {}): Promise<FileItem[]> => {
  const result = await readDocx(makeDocx(body, extra))
  if (!result.success) throw new Error(result.error)
  const items = await parseQuestions(result.data)
  // A question without an error can always be saved (3.3)
  for (const i of items) {
    if (i.kind === 'question' && i.problems.length === 0) {
      expect(checkContent({ text: i.text, options: i.options.map((o) => o.text), correct: i.correct, difficulty: i.difficulty }).ok).toBe(true)
    }
  }
  return items
}
export const questions = async (body: string, extra: Parts = {}) => (await read(body, extra)).filter((i): i is FileQuestion => i.kind === 'question')
export const show = (q: FileQuestion) => [q.text, ...q.options.map((o) => `${o.letter}:${o.text}`), q.correct, q.difficulty,
  ...q.problems.map((x) => ('letter' in x ? `${x.code}${x.letter}` : x.code)), ...q.notes].join('|')
export const GOOD = 'ما حكم النية؟|0:سنة|1:فرض|2:مكروهة|3:مباحة|1|EASY'
export const one = async (body: string, extra: Parts = {}) => { const q = await questions(body, extra); expect(q).toHaveLength(1); return show(q[0]) }
