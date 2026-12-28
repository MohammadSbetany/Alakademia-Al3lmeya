import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'

type Bytes = Uint8Array<ArrayBuffer>
export type SplitResult = { pageCount: number; nextPage: number } | { refused: 'password' | 'damaged' }
export type SplitInput = {
  size: number
  firstPage: number
  /** Runs before the first `save` */
  opened: (pageCount: number) => Promise<void>
  /** The bytes from `begin` up to, but not including, `end` */
  read: (begin: number, end: number) => Promise<Bytes>
  save: (page: number, bytes: Bytes) => Promise<void>
}

export const SPLIT_LIMITS = {
  /** After one of these two, the step ends and the next request continues. For the read and for the written bytes */
  stepBytes: 64 * 1024 * 1024,
  stepMs: 15_000,
  /** Work for opening the file, and then for each page. A cut file of 150 MB keeps pdfjs busy for minutes */
  patienceMs: 30_000,
  /** 1 KB can have a million pages, because lists of pages can repeat, and each one becomes a file. Real books have about 500 */
  pages: 10_000,
  /** For the objects of pdfjs */
  heapMb: 1024,
  /** For everything in the process, also unpacked bytes */
  memoryMb: 1536,
}

type Message =
  | { type: 'started' }
  | { type: 'read'; id: number; begin: number; end: number }
  | { type: 'opened'; id: number; pageCount: number }
  | { type: 'page'; id: number; page: number; bytes: Bytes }
  | { type: 'refused'; reason: 'password' | 'damaged' }
  | { type: 'done'; nextPage: number }

/**
 * Cuts out some pages, starting at `firstPage`. Throws when `opened`, `read` or `save` throws, or when the process
 * cannot start. After the answer nothing is read or saved any more.
 */
export function splitPages(input: SplitInput, limits = SPLIT_LIMITS): Promise<SplitResult> {
  const { size, firstPage, opened, read, save } = input
  return new Promise((resolve, reject) => {
    const task = {
      site: process.pid, size, firstPage, maxBytes: limits.stepBytes, maxMs: limits.stepMs,
      maxPages: limits.pages, maxMemory: limits.memoryMb * 1024 * 1024,
    }
    const child = fork(fileURLToPath(new URL('./split-process.mjs', import.meta.url)), [JSON.stringify(task)], {
      execArgv: [`--max-old-space-size=${limits.heapMb}`],
      env: {} as NodeJS.ProcessEnv, // It reads files of other people and needs no secret
      serialization: 'advanced', // For bytes
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'], // Its messages can have texts of the file
    })
    let started = false
    let ended = false
    let pageCount = 0
    const calls: Promise<unknown>[] = []

    // Only the time of the process counts. Slow storage must not make a good book "damaged"
    let open = 0 // Calls to the storage or the database without an answer yet
    let left = limits.patienceMs
    let since = 0
    let timer: NodeJS.Timeout | undefined
    const run = () => {
      since = Date.now()
      timer = setTimeout(giveUp, left)
    }
    const pause = () => {
      clearTimeout(timer)
      left -= Date.now() - since
    }

    const finish = (end: () => void) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      void Promise.allSettled(calls).then(end)
    }
    // Before the start it is a mistake of the site, and the upload must not be called damaged and deleted
    const giveUp = (error?: unknown) =>
      finish(() => (started ? resolve({ refused: 'damaged' }) : reject(error ?? new Error('The process for the check did not start'))))

    const answer = (id: number, work: Promise<Bytes | void>) => {
      if (open++ === 0) pause()
      calls.push(work)
      work.then(
        (bytes) => {
          if (ended) return
          child.send({ id, bytes }, () => {}) // When it is gone, `exit` follows
          if (--open === 0) run()
        },
        (error) => finish(() => reject(error))
      )
    }

    child.on('message', (data) => {
      const message = data as Message
      if (ended) return // Sent before the process was stopped
      if (message.type === 'started') started = true
      else if (message.type === 'read') answer(message.id, read(message.begin, message.end))
      else if (message.type === 'opened') {
        left = limits.patienceMs
        pageCount = message.pageCount
        answer(message.id, opened(pageCount))
      } else if (message.type === 'page') {
        left = limits.patienceMs
        answer(message.id, save(message.page, message.bytes))
      } else if (message.type === 'refused') finish(() => resolve({ refused: message.reason }))
      else finish(() => resolve({ pageCount, nextPage: message.nextPage }))
    })
    child.on('error', giveUp)
    child.on('exit', (_code, signal) => {
      // The system had no memory left, maybe because of another program. A good book must not be deleted for it
      if (signal === 'SIGKILL') finish(() => reject(new Error('The process for the check was stopped')))
      else giveUp() // Also after an error of pdfjs for a broken page, and too much memory
    })
    run()
  })
}
