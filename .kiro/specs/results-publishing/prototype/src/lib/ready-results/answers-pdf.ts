import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { AnswersData } from './answers'

export type AnswersPdf = { bytes: Uint8Array<ArrayBuffer> } | { unknownSignIn: number }

/** The template and its fonts. Not bundled, so the built site reads them from the project folder too */
const FOLDER = join(process.cwd(), 'src/lib/ready-results')
const MAX_MS = 30_000

/** Requirement 4. Nothing is stored. Throws when the file cannot be made for another reason than 4.7 */
export function answersPdf(data: AnswersData): Promise<AnswersPdf> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(FOLDER, 'answers-worker.mjs'), { workerData: { folder: FOLDER, data }, env: {} })
    const end = (finish: () => void) => { clearTimeout(timer); void worker.terminate(); finish() }
    const fail = () => end(() => reject(new Error('The answers PDF could not be made')))
    const timer = setTimeout(fail, MAX_MS)
    worker.on('error', fail)
    worker.on('exit', fail) // After a result, the promise is settled already
    worker.on('message', (m: { bytes: Uint8Array<ArrayBuffer> } | { failed: true; question: number | null }) => {
      if ('bytes' in m) end(() => resolve({ bytes: m.bytes }))
      else if (m.question !== null) { const unknownSignIn = m.question; end(() => resolve({ unknownSignIn })) }
      else fail()
    })
  })
}
