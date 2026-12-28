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
    if (process.memoryUsage.rss() > maxMemory) process.kill(process.pid, 'SIGUSR2') // Not SIGKILL: that is what the system sends
    if (process.ppid !== site) process.kill(process.pid, 'SIGKILL')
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

/**
 * Every sign once, each in a place of its own. This comes before the file: where a line ends at a sign without a shape,
 * the compiler does not report it but crashes, and nobody would learn which question it is
 */
const place = (sign) => ({ letter: '', text: { ltr: false, lines: [sign] } })
function allHaveShapes(signs, quran = false) {
  if (signs.size === 0) return true
  const question = { number: 0, quran, text: place('').text, options: [...signs].map(place), answer: place('') }
  return write({ ...empty, questions: [question] }) !== null
}
const signsIn = (questions) => new Set(questions.flatMap((question) =>
  [question.text, ...question.options.map((option) => option.text)].flatMap((text) => text.lines.flatMap(signsOf))))

// The name of a class or subject may have such a sign, for example a star. It is left out there. A question is never changed
const inFacts = new Set(data.facts.flat().flatMap(signsOf))
if (!allHaveShapes(inFacts)) {
  const unknown = new Set([...inFacts].filter((sign) => !allHaveShapes(new Set([sign]))))
  const known = (text) => signsOf(text).filter((sign) => !unknown.has(sign)).join('')
  data.facts = data.facts.map(([label, value]) => [label, known(value)])
}

const allKnown = [true, false].every((quran) =>
  allHaveShapes(signsIn(data.questions.filter((question) => question.quran === quran)), quran))
const wrong = allKnown ? null : data.questions.find((question) => !allHaveShapes(signsIn([question]), question.quran))
const file = wrong ? null : write(data)
if (file) process.stdout.write(file)
else {
  process.exitCode = wrong ? 2 : 1
  if (wrong) process.stdout.write(String(wrong.number))
}
