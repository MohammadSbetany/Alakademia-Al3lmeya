import { Worker } from 'node:worker_threads'

export type Refusal = 'password' | 'damaged'
export type SplitResult = { pageCount: number; nextPage: number } | { refused: Refusal }
export type SplitInput = {
  size: number
  firstPage: number
  /** Runs before the first `save` */
  opened: (pageCount: number) => Promise<void>
  read: (begin: number, end: number) => Promise<Uint8Array<ArrayBuffer>>
  save: (page: number, bytes: Uint8Array<ArrayBuffer>) => Promise<void>
}

const STEP_BYTES = 64 * 1024 * 1024
const STEP_MS = 15_000
/** Work of the worker for opening the file, and then for each page. A cut file of 150 MB keeps pdfjs busy for minutes */
const PATIENCE_MS = 30_000

type Message =
  | { type: 'started' }
  | { type: 'read'; id: number; begin: number; end: number }
  | { type: 'page'; id: number; page: number; bytes: Uint8Array<ArrayBuffer> }
  | { type: 'opened'; id: number; pageCount: number }
  | { type: 'refused'; reason: Refusal }
  | { type: 'done'; nextPage: number }

/** Splits some pages, starting at `firstPage`. Throws only when `opened`, `read` or `save` throws */
export function splitPages({ size, firstPage, opened, read, save }: SplitInput): Promise<SplitResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./split-worker.mjs', import.meta.url), {
      workerData: { size, firstPage, maxBytes: STEP_BYTES, maxMs: STEP_MS },
    })
    let pageCount = 0
    let started = false
    const calls: Promise<unknown>[] = []
    let open = 0 // Calls to the storage or the database without an answer yet
    let left = PATIENCE_MS
    let since = Date.now()
    let timer: NodeJS.Timeout | undefined

    const finish = (end: () => void) => {
      clearTimeout(timer)
      void worker.terminate()
      void Promise.allSettled(calls).then(end) // Nothing is written after the answer
    }
    const giveUp = () => finish(() => resolve({ refused: 'damaged' }))
    // Only the time of the worker counts. Slow storage must not make a good book "damaged"
    const run = () => { since = Date.now(); timer = setTimeout(giveUp, left) }
    const pause = () => { clearTimeout(timer); left -= Date.now() - since }
    const answer = (id: number, work: Promise<Uint8Array<ArrayBuffer> | void>) => {
      if (open++ === 0) pause()
      calls.push(work)
      work.then(
        (bytes) => { worker.postMessage({ id, bytes }); if (--open === 0) run() },
        (error) => finish(() => reject(error))
      )
    }
    run()

    worker.on('message', (m: Message) => {
      if (m.type === 'started') started = true
      else if (m.type === 'read') answer(m.id, read(m.begin, m.end))
      else if (m.type === 'page') { left = PATIENCE_MS; answer(m.id, save(m.page, m.bytes)) }
      else if (m.type === 'opened') { left = PATIENCE_MS; pageCount = m.pageCount; answer(m.id, opened(pageCount)) }
      else if (m.type === 'refused') finish(() => resolve({ refused: m.reason }))
      else finish(() => resolve({ pageCount, nextPage: m.nextPage }))
    })
    // After the start: an error that pdfjs did not catch, for example for a broken page.
    // Before it: a mistake of the site. The upload must not be called damaged and deleted
    worker.on('error', (error) => (started ? giveUp() : finish(() => reject(error))))
    worker.on('exit', giveUp) // Does nothing after an answer
  })
}
