import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type { AnswersData } from './answers'

export type AnswersPdf = { bytes: Uint8Array<ArrayBuffer> } | { unknownSignIn: number }

/** The template and its fonts. Not bundled, so the built site reads them from the project folder too */
const PROGRAM = join(process.cwd(), 'src/lib/ready-results/answers-maker.mjs')
const MAX_MS = 30_000

/**
 * A program of its own, not a thread: the compiler keeps about 95 MB for each file until its process ends, nothing can stop it in the
 * middle of its work, and a crash would stop the site. It gets no environment, so it knows no secret
 */
const make = (data: AnswersData) => new Promise<AnswersPdf>((resolve, reject) => {
  const program = spawn(process.execPath, [PROGRAM], { env: {} as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'ignore'], timeout: MAX_MS, killSignal: 'SIGKILL' })
  const parts: Buffer[] = []
  const fail = () => reject(new Error('The answers PDF could not be made'))
  program.stdout.on('data', (part: Buffer) => parts.push(part))
  program.stdin.on('error', () => {}) // It ended before it read everything: `close` says so
  program.on('error', fail)
  program.on('close', (code) => {
    const output = Buffer.concat(parts)
    if (code === 0 && output.length > 0) resolve({ bytes: new Uint8Array(output) })
    else if (code === 2) resolve({ unknownSignIn: Number(output.toString()) })
    else fail()
  })
  program.stdin.end(JSON.stringify(data))
})

let last: Promise<unknown> = Promise.resolve()
/** Requirement 4. Nothing is stored. One after another, because each needs up to 500 MB. Throws when the file cannot be made for another reason than 4.7 */
export function answersPdf(data: AnswersData): Promise<AnswersPdf> {
  const mine = last.then(() => make(data))
  last = mine.catch(() => {})
  return mine
}
