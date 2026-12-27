// A program of its own, started by answers-pdf.ts. The data comes on stdin, the file goes to stdout.
// Exit 0: the file. Exit 2: a sign without a shape, and stdout has the number of the question. Everything else: it could not be made.
// Nothing is printed: an error of the compiler can contain the text of a question (6.7)
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler'

const folder = dirname(process.argv[1])
const FONTS = ['IBMPlexSansArabic-Regular', 'IBMPlexSansArabic-Bold', 'ScheherazadeNew-Regular']
const compiler = NodeCompiler.create({
  workspace: folder, // The compiler can read nothing outside of this folder
  fontArgs: [{ fontBlobs: FONTS.map((name) => readFileSync(join(folder, 'fonts', `${name}.ttf`))) }],
})
// PDF/A-2u: all fonts are inside, and a sign without a shape in the fonts is an error, never an empty box (4.5, 4.7)
const write = (data) => compiler.pdf({ mainFilePath: join(folder, 'answers.typ'), inputs: { data: JSON.stringify(data) } }, { pdfStandard: 'a-2u' })
/** Null: it has a sign without a shape */
function tryToWrite(data) {
  try { return write(data) } catch (error) {
    if (String(error?.message).includes('could not be displayed')) return null
    throw error
  }
}

const data = JSON.parse(readFileSync(0, 'utf8'))
const empty = { ...data, facts: [], questions: [] }
const letters = new Intl.Segmenter('ar', { granularity: 'grapheme' })
const signsOf = (text) => [...letters.segment(text)].map((l) => l.segment)
// The name of a class or subject may have such a sign, for example a star. It is left out there. A question is never changed
const shownOnly = (text) => signsOf(text).filter((sign) => tryToWrite({ ...empty, facts: [['', sign]] })).join('')
if (!tryToWrite({ ...data, questions: [] })) data.facts = data.facts.map(([label, value]) => [label, shownOnly(value)])

/** Every sign of a question once. Enough to find the wrong one, and much faster than the whole question */
function brief(question) {
  const all = [question.text, ...question.options.map((o) => o.text)].flatMap((t) => t.lines).join(' ')
  const text = { ltr: false, lines: [[...new Set(signsOf(all))].join(' ')] }
  return { ...question, text, options: [], answer: { letter: '', text } }
}
const file = tryToWrite(data)
if (file) process.stdout.write(file)
else {
  const wrong = data.questions.find((q) => !tryToWrite({ ...empty, questions: [brief(q)] }))
  process.exitCode = wrong ? 2 : 1
  process.stdout.write(String(wrong?.number ?? ''))
}
