import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type { AnswersData } from './answers'

/** BUSY: too many files wait already, or nobody waits for this one any more */
export type AnswersPdf = { bytes: Uint8Array<ArrayBuffer> } | { unknownSignIn: number } | 'BUSY'

/** The program was stopped, because it needed too much time or memory. Trying again gives the same (4.15) */
export class AnswersTooLong extends Error {}

/** The program, its template and its fonts. Not bundled: also the built site reads them from this folder */
const PROGRAM = join(process.cwd(), 'src/lib/ready-results/answers-maker.mjs')
const MAX_MS = 30_000
const MAX_WAITING = 5

/**
 * A program of its own, not a thread: the compiler keeps about 95 MB for each file until its process ends, nothing can
 * stop it in the middle of its work, and a crash would stop the site. It gets no environment, so it knows no secret, and
 * what it writes about an error is thrown away, because it can contain the text of a question (6.7)
 */
const make = (data: AnswersData, signal?: AbortSignal) => new Promise<AnswersPdf>((resolve, reject) => {
  const program = spawn(process.execPath, [PROGRAM], {
    env: {} as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'ignore'], timeout: MAX_MS, killSignal: 'SIGKILL', signal,
  })
  const parts: Buffer[] = []
  const fail = (Failure: typeof AnswersTooLong | typeof Error = Error) =>
    signal?.aborted ? resolve('BUSY') : reject(new Failure('The answers PDF could not be made'))
  program.on('error', () => fail())
  // Without a free file handle there is no program and no pipe, only the error, which comes after this line
  if (!program.stdout) return
  program.stdout.on('data', (part: Buffer) => parts.push(part))
  program.stdin.on('error', () => {}) // It ended before it read everything: `close` says so
  program.on('close', (code, killedBy) => {
    const output = Buffer.concat(parts)
    const question = code === 2 ? Number(output.toString()) : 0
    if (code === 0 && output.length > 0) resolve({ bytes: new Uint8Array(output) })
    else if (question >= 1) resolve({ unknownSignIn: question })
    // SIGUSR2: its own limit of memory. `killed`: the limit of time. SIGKILL from the system says nothing about the texts
    else fail(killedBy === 'SIGUSR2' || program.killed ? AnswersTooLong : Error)
  })
  program.stdin.end(JSON.stringify(data))
})

type Queue = { busy: boolean; waiting: Set<() => void> }
// One queue for the whole site, however its files are built
const shared = globalThis as typeof globalThis & { answersPdfs?: Queue }
const queue = (shared.answersPdfs ??= { busy: false, waiting: new Set() })

/** True: now it is my turn, and leaveQueue() must follow. False: too many wait, or the request has ended */
function myTurn(signal?: AbortSignal): Promise<boolean> | boolean {
  if (signal?.aborted) return false
  if (!queue.busy) return (queue.busy = true)
  if (queue.waiting.size >= MAX_WAITING) return false
  return new Promise((resolve) => {
    const start = () => {
      signal?.removeEventListener('abort', leave)
      resolve(true)
    }
    const leave = () => {
      queue.waiting.delete(start)
      resolve(false)
    }
    queue.waiting.add(start)
    signal?.addEventListener('abort', leave, { once: true })
  })
}
function leaveQueue() {
  const [next] = queue.waiting
  queue.waiting.delete(next)
  if (next) next()
  else queue.busy = false
}

/**
 * Requirement 4. Nothing is stored. One file after another, because each needs up to 500 MB, and only a few may wait.
 * `signal`: of the request. When its page is closed or loaded again, its file is stopped or not begun.
 * Throws when the file cannot be made for another reason than 4.7
 */
export async function answersPdf(data: AnswersData, signal?: AbortSignal): Promise<AnswersPdf> {
  if (!(await myTurn(signal))) return 'BUSY'
  try {
    return await make(data, signal)
  } finally {
    leaveQueue()
  }
}
