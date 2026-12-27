// A program of its own, started by answers-pdf.ts. The data comes on stdin, and the file goes to stdout.
// Exit 0: the file. Exit 2: a question has a sign without a shape, and stdout has its number. Everything else: a failure.
// It prints nothing else, because an error of the compiler can contain the text of a question (6.7)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler'

// The largest real file needs less than 1.5 GB, but one of strange texts, for example 2,000 marks on one letter, took 5 GB.
// A thread looks at it, because the compiler gives this one no time. It also ends the program when the site has ended
const workerData = { site: process.ppid, maxMemory: 2_000_000_000 }
new Worker(
  `const { site, maxMemory } = require('node:worker_threads').workerData
  setInterval(() => {
    if (process.memoryUsage.rss() > maxMemory || process.ppid !== site) process.kill(process.pid, 'SIGKILL')
  }, 50)`,
  { eval: true, workerData },
).unref()

const folder = import.meta.dirname
const FONTS = ['IBMPlexSansArabic-Regular', 'IBMPlexSansArabic-Bold', 'ScheherazadeNew-Regular']
const compiler = NodeCompiler.create({
  workspace: folder, // The template can read nothing outside of this folder
  fontArgs: [{ fontBlobs: FONTS.map((name) => readFileSync(join(folder, 'fonts', `${name}.ttf`))) }],
})

/**
 * Null: it has a sign without a shape. With PDF/A-2u all fonts are inside, and such a sign is an error, never an empty
 * box (4.5, 4.7)
 */
function write(data) {
  const document = { mainFilePath: join(folder, 'answers.typ'), inputs: { data: JSON.stringify(data) } }
  try {
    return compiler.pdf(document, { pdfStandard: 'a-2u' })
  } catch (error) {
    if (/could not be displayed|disallowed codepoint/.test(String(error?.message))) return null
    throw error
  }
}

const data = JSON.parse(readFileSync(0, 'utf8'))
const empty = { ...data, facts: [], questions: [] }
const letters = new Intl.Segmenter('ar', { granularity: 'grapheme' })
const signsOf = (text) => Array.from(letters.segment(text), ({ segment }) => segment)

// The name of a class or subject may have such a sign, for example a star. It is left out there. A question is never changed
if (!write({ ...data, questions: [] })) {
  const unknown = new Set(signsOf(data.facts.flat().join('')).filter((sign, i, all) =>
    all.indexOf(sign) === i && !write({ ...empty, facts: [['', sign]] })))
  const known = (text) => signsOf(text).filter((sign) => !unknown.has(sign)).join('')
  data.facts = data.facts.map(([label, value]) => [label, known(value)])
}

/** Every sign of a question once. Enough to find the wrong one, and much faster than the whole question */
function brief(question) {
  const lines = [question.text, ...question.options.map((option) => option.text)].flatMap((text) => text.lines)
  const text = { ltr: false, lines: [[...new Set(signsOf(lines.join(' ')))].join(' ')] }
  return { ...question, text, options: [], answer: { letter: '', text } }
}

const file = write(data)
if (file) process.stdout.write(file)
else {
  const wrong = data.questions.find((question) => !write({ ...empty, questions: [brief(question)] }))
  process.exitCode = wrong ? 2 : 1
  if (wrong) process.stdout.write(String(wrong.number))
}
