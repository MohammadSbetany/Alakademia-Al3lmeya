// Runs in its own thread, because the compiler works for some seconds without a break.
// The messages say only what happened: an error of the compiler can contain the text of a question (6.7)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler'

const { folder, data } = workerData
const FONTS = ['IBMPlexSansArabic-Regular', 'IBMPlexSansArabic-Bold', 'ScheherazadeNew-Regular']
const compiler = NodeCompiler.create({
  workspace: folder, // The compiler can read nothing outside this folder
  fontArgs: [{ fontBlobs: FONTS.map((name) => readFileSync(join(folder, 'fonts', `${name}.ttf`))) }],
})
// PDF/A-2u: all fonts are inside, and a sign without a shape in the fonts is an error, never an empty box (4.5, 4.7)
const write = (questions) => compiler.pdf(
  { mainFilePath: join(folder, 'answers.typ'), inputs: { data: JSON.stringify({ ...data, questions }) } }, { pdfStandard: 'a-2u' })
const unknownSign = (error) => String(error?.message).includes('could not be displayed')

let result
try {
  result = { bytes: write(data.questions) }
} catch (error) {
  // Which question? The first one that also fails alone
  const found = unknownSign(error) && data.questions.find((q) => { try { write([q]); return false } catch (e) { return unknownSign(e) } })
  result = { failed: true, question: found ? found.number : null }
}
parentPort.postMessage(result)
