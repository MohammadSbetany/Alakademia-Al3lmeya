import { Worker } from 'node:worker_threads'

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
  /** After one of these two, the step ends and the next request continues */
  stepBytes: 64 * 1024 * 1024,
  stepMs: 15_000,
  /** Work for opening the file, and then for each page. A cut file of 150 MB keeps pdfjs busy for minutes */
  patienceMs: 30_000,
  /** For the objects of pdfjs. The bytes of the file are not counted here */
  heapMb: 1024,
}

type Message =
  | { type: 'started' }
  | { type: 'read'; id: number; begin: number; end: number }
  | { type: 'opened'; id: number; pageCount: number }
  | { type: 'page'; id: number; page: number; bytes: Bytes }
  | { type: 'refused'; reason: 'password' | 'damaged' }
  | { type: 'done'; nextPage: number }

/**
 * Cuts out some pages, starting at `firstPage`. Throws when `opened`, `read` or `save` throws, or when the worker
 * cannot start. After the answer nothing is read or saved any more.
 */
export function splitPages(input: SplitInput, limits = SPLIT_LIMITS): Promise<SplitResult> {
  const { size, firstPage, opened, read, save } = input
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./split-worker.mjs', import.meta.url), {
      workerData: { size, firstPage, maxBytes: limits.stepBytes, maxMs: limits.stepMs },
      resourceLimits: { maxOldGenerationSizeMb: limits.heapMb },
      env: {}, // It reads files of other people and needs no secret
    })
    let started = false
    let ended = false
    let pageCount = 0
    const calls: Promise<unknown>[] = []

    // Only the time of the worker counts. Slow storage must not make a good book "damaged"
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
      void worker.terminate()
      void Promise.allSettled(calls).then(end)
    }
    // Before the start it is a mistake of the site, and the upload must not be called damaged and deleted
    const giveUp = (error?: unknown) =>
      finish(() => (started ? resolve({ refused: 'damaged' }) : reject(error ?? new Error('The worker did not start'))))

    const answer = (id: number, work: Promise<Bytes | void>) => {
      if (open++ === 0) pause()
      calls.push(work)
      work.then(
        (bytes) => {
          if (ended) return
          worker.postMessage({ id, bytes })
          if (--open === 0) run()
        },
        (error) => finish(() => reject(error))
      )
    }

    worker.on('message', (message: Message) => {
      if (ended) return // Sent before the worker was stopped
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
    worker.on('error', giveUp) // Also an error of pdfjs for a broken page, and too much memory
    worker.on('exit', () => giveUp())
    run()
  })
}
