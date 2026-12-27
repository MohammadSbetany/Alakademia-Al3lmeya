import { db } from '@/lib/db'
import { createQuestion, setHidden, type Content } from '@/lib/question-bank'
import { importQuestions, prepareImport } from '@/lib/question-import'
// The Word files of the tests. This seed never runs on the real site, so it may use them too
import { lines, makeDocx } from '../../tests/unit/question-import/make-docx'
import { as, done, pastMoment, seedId, SeedError, type World } from './tools'

/**
 * Made up, about numbers: nobody takes them for real questions of the academy, and everyone can answer them in an exam.
 * One third is easy, one third medium and one third hard.
 */
export function madeUpQuestion(number: number): Content {
  const [a, b, c] = [number + 10, (number % 7) + 3, (number % 5) + 3]
  const kinds = [
    { difficulty: 'EASY' as const, asks: `كم يساوي ${a} + ${b}؟`, answer: a + b },
    { difficulty: 'MEDIUM' as const, asks: `كم يساوي ${a} × ${b}؟`, answer: a * b },
    {
      difficulty: 'HARD' as const, answer: a * b - c,
      asks: `في مكتبة ${a} رفًا، وعلى كل رف ${b} كتب. استعار الطلاب منها ${c} كتب. كم كتابًا بقي في المكتبة؟`,
    },
  ]
  const { difficulty, asks, answer } = kinds[number % 3]
  const options = [answer + 1, answer - 2, answer + 10].map(String)
  const correct = number % 4
  options.splice(correct, 0, String(answer))
  return { text: `سؤال تجريبي ${number}: ${asks}`, options, correct, difficulty }
}

const LETTERS = ['أ', 'ب', 'ج', 'د']
const DIFFICULTY = { EASY: 'سهل', MEDIUM: 'متوسط', HARD: 'صعب' }
const asText = ({ text, options, correct, difficulty }: Content) =>
  [text, ...options.map((option, i) => `${LETTERS[i]}) ${option}`), `الإجابة: ${LETTERS[correct]}`, `الصعوبة: ${DIFFICULTY[difficulty]}`].join('\n')
const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

/** One step, not one for each question, so it is fast */
async function importFile({ now, begin, people: { admin } }: World, subjectId: string, name: string, wanted: number[]): Promise<void> {
  const moment = pastMoment(now, begin, '11:00')
  const fileName = `${name}.docx`
  if (await db.questionImport.findFirst({ where: { subjectId, fileName } })) return
  const file = makeDocx(lines(wanted.map((number) => asText(madeUpQuestion(number))).join('\n\n')))
  const { previewId } = await done(() => prepareImport(admin, { subjectId, fileName, file }, moment))
  await done(() => importQuestions(as(admin, moment), { previewId, changed: [] }))
}

/** Two banks with 30 questions each. The teacher wrote the last ten with the form, and one of them is hidden */
export async function seedQuestions(world: World): Promise<void> {
  const { now, begin, people: { admin, teacher }, fiqh, tafsir } = world
  await importFile(world, fiqh.subjectId, 'أسئلة الفقه التجريبية', numbers(1, 30))
  await importFile(world, tafsir.subjectId, 'أسئلة التفسير التجريبية', numbers(31, 50))
  const moment = pastMoment(now, begin, '11:30')
  for (const number of numbers(51, 60)) {
    const id = seedId('question', String(number))
    if (await db.question.findUnique({ where: { id }, select: { id: true } })) continue
    const content = madeUpQuestion(number)
    const outcome = await createQuestion(as(teacher, moment), { id, subjectId: tafsir.subjectId, content, addAnyway: true })
    if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'questionBank.duplicate')
    if (number === 60) await done(() => setHidden(as(admin, moment), { id, hidden: true }))
  }
}

/** The first `count` questions of a bank that the seed made and nobody has hidden */
export async function someQuestions(subjectId: string, from: number, count: number): Promise<string[]> {
  const found = await db.question.findMany({
    where: { subjectId, hiddenAt: null, versions: { some: { text: { startsWith: 'سؤال تجريبي ' } } } },
    // Those of a file come first and have their place in it. The others were all made at the same moment
    orderBy: [{ importNumber: 'asc' }, { id: 'asc' }], select: { id: true }, skip: from, take: count,
  })
  return found.map(({ id }) => id)
}
