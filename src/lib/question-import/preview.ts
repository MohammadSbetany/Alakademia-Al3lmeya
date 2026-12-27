import { z } from 'zod'
import { questionKeys, type QuestionKeys } from '@/lib/question-bank/text'
import { breathe, type FileItem, type FileOther, type FileProblem, type FileQuestion } from './parse-questions'

// What a preview says about each question of a file. No database here

export type PreviewProblem = FileProblem | { code: 'inBank' | 'inBankHidden' | 'inFile' }
export type PreviewQuestion = Omit<FileQuestion, 'problems'> & { problems: PreviewProblem[] }
export type PreviewItem = PreviewQuestion | FileOther

export const isQuestion = (item: PreviewItem): item is PreviewQuestion => item.kind === 'question'

export const keysOf = ({ text, options }: PreviewQuestion): QuestionKeys =>
  questionKeys({ text, options: options.map((option) => option.text) })

/** What the bank says about these keys: the exact ones with "all are hidden", and the similar ones that it has */
export type Known = { exact: Map<string, boolean>; similar: Set<string> }

/** 5.11 and 5.12: compares the questions with the bank and with each other */
export async function compare(
  items: FileItem[],
  findKnown: (exact: string[], similar: string[]) => Promise<Known>
): Promise<PreviewItem[]> {
  const compared: PreviewItem[] = items.map((item) =>
    item.kind === 'question' ? { ...item, problems: [...item.problems], notes: [...item.notes] } : item
  )
  // The others cannot be in a bank, and a text that is too long is only here in part
  const complete = compared.filter(isQuestion).filter(
    ({ options, problems }) => options.length === 4 && !problems.some(({ code }) => code === 'tooLong')
  )
  const keyed: { q: PreviewQuestion; keys: QuestionKeys }[] = []
  for (const q of complete) {
    if (keyed.length % 200 === 199) await breathe()
    keyed.push({ q, keys: keysOf(q) })
  }
  const known = await findKnown(keyed.map(({ keys }) => keys.exactKey), keyed.map(({ keys }) => keys.similarKey))
  const [exact, similar] = [new Set<string>(), new Set<string>()]
  for (const { q, keys } of keyed) {
    const hidden = known.exact.get(keys.exactKey)
    if (hidden !== undefined) q.problems.push({ code: hidden ? 'inBankHidden' : 'inBank' })
    else if (exact.has(keys.exactKey)) q.problems.push({ code: 'inFile' })
    if (q.problems.length > 0) continue
    if (known.similar.has(keys.similarKey) || similar.has(keys.similarKey)) q.notes.push('similar')
    exact.add(keys.exactKey)
    similar.add(keys.similarKey)
  }
  return compared
}

/** 6.6: selected at first */
export const selectedAtFirst = ({ problems, notes }: PreviewQuestion): boolean =>
  problems.length === 0 && !notes.includes('similar')

/** `changed`: the numbers whose selection admin changed. A question with an error is never chosen */
export function chosenOf(items: PreviewItem[], changed: number[]): PreviewQuestion[] {
  const other = new Set(changed)
  return items.filter(isQuestion).filter((q) => q.problems.length === 0 && selectedAtFirst(q) !== other.has(q.number))
}

const isInBank = ({ code }: PreviewProblem) => code === 'inBank' || code === 'inBankHidden'
const isDuplicate = (problem: PreviewProblem) => isInBank(problem) || problem.code === 'inFile'

/** 6.5. The same question can be in several */
const FILTERS = {
  valid: (q: PreviewQuestion) => q.problems.length === 0,
  errors: (q: PreviewQuestion) => q.problems.some((problem) => !isDuplicate(problem)),
  duplicates: (q: PreviewQuestion) => q.problems.some(isDuplicate),
  notes: (q: PreviewQuestion) => q.notes.length > 0,
}
export type PreviewFilter = keyof typeof FILTERS

// Unknown values count as "all", and a wrong page number as the first page
const previewView = z.object({
  filter: z.enum(['valid', 'errors', 'duplicates', 'notes']).optional().catch(undefined),
  page: z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1),
})
export type PreviewView = z.infer<typeof previewView>
export const readPreviewView = (query: Record<string, unknown>): PreviewView => previewView.parse(query)

const PAGE_SIZE = 20
const MAX_ITEMS = 100

/** 20 questions each, with the texts between them. Many texts without questions, such as a whole book, get pages too */
function pagesOf(items: PreviewItem[]): PreviewItem[][] {
  const pages: PreviewItem[][] = [[]]
  let questions = 0
  let left = items.filter(isQuestion).length
  for (const item of items) {
    if ((questions === PAGE_SIZE && left > 0) || pages.at(-1)!.length === MAX_ITEMS) {
      pages.push([])
      questions = 0
    }
    pages.at(-1)!.push(item)
    if (isQuestion(item)) { questions += 1; left -= 1 }
  }
  return pages
}

/** 6.4: in the order of the file, without a filter also the other texts between the questions */
export function pageOf(items: PreviewItem[], { filter, page }: PreviewView) {
  const questions = items.filter(isQuestion)
  const all = pagesOf(filter ? questions.filter(FILTERS[filter]) : items)
  const current = Math.min(page, all.length)
  return {
    items: all[current - 1],
    page: current,
    pages: all.length,
    totals: {
      valid: questions.filter(FILTERS.valid).length,
      errors: questions.filter(FILTERS.errors).length,
      duplicates: questions.filter(FILTERS.duplicates).length,
      notes: questions.filter(FILTERS.notes).length,
    },
    /** How many are selected before admin changes anything */
    selected: questions.filter(selectedAtFirst).length,
    /** 6.10: no import button */
    allInBank: questions.every((q) => q.problems.some(isInBank)),
  }
}
