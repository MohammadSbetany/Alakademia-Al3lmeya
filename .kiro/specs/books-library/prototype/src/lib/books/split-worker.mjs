// Runs in its own thread: a damaged PDF can neither stop the site nor keep it busy.
// It knows nothing about storage. It asks for bytes and gives back one PDF per page.
import { parentPort, workerData } from 'node:worker_threads'
import { getDocument, PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs'
// Sets globalThis.pdfjsWorker. Without it pdfjs looks for this file by its path, and fails in a bundle
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'

parentPort.postMessage({ type: 'started' }) // From here on, an error is a problem of the file

const { size, firstPage, maxBytes, maxMs } = workerData
const MAX_READS = 8
const MAX_WAITING_PAGES = 4

const waiting = new Map()
let nextId = 0
/** Asks the main thread, and waits for its answer */
const ask = (message) =>
  new Promise((resolve) => {
    waiting.set(++nextId, resolve)
    parentPort.postMessage({ ...message, id: nextId }, message.bytes ? [message.bytes.buffer] : [])
  })
parentPort.on('message', ({ id, bytes }) => {
  waiting.get(id)(bytes)
  waiting.delete(id)
})

/** Runs at most `max` calls at the same time */
function limit(max) {
  let running = 0
  const queue = []
  const next = () => {
    if (running >= max || queue.length === 0) return
    running++
    queue.shift()().finally(() => { running--; next() })
  }
  return (call) => new Promise((resolve) => { queue.push(() => call().then(resolve)); next() })
}

let bytesRead = 0
const readSlot = limit(MAX_READS)
class Range extends PDFDataRangeTransport {
  async requestDataRange(begin, end) {
    bytesRead += end - begin
    this.onDataRange(begin, await readSlot(() => ask({ type: 'read', begin, end })))
  }
}

const started = Date.now()
const pdf = await getDocument({
  range: new Range(size, null), rangeChunkSize: 65_536, disableAutoFetch: true, disableStream: true, verbosity: 0,
}).promise.catch((error) => {
  parentPort.postMessage({ type: 'refused', reason: error.name === 'PasswordException' ? 'password' : 'damaged' })
  process.exit()
})
if (pdf.numPages < 1) {
  parentPort.postMessage({ type: 'refused', reason: 'damaged' })
  process.exit()
}
await ask({ type: 'opened', pageCount: pdf.numPages }) // The number is saved before the first page is

const saveSlot = limit(MAX_WAITING_PAGES)
const saving = []
let page = firstPage
const openBytes = bytesRead
// Always at least one page, so every step makes progress
for (; page <= pdf.numPages; page++) {
  if (page > firstPage && (bytesRead - openBytes > maxBytes || Date.now() - started > maxMs)) break
  const bytes = await pdf.extractPages([{ document: null, includePages: [page - 1] }])
  if (!bytes) {
    parentPort.postMessage({ type: 'refused', reason: 'damaged' })
    process.exit()
  }
  const number = page
  saving.push(saveSlot(() => ask({ type: 'page', page: number, bytes })))
  if (saving.length >= MAX_WAITING_PAGES) await saving.shift()
}
await Promise.all(saving)
parentPort.postMessage({ type: 'done', nextPage: page })
process.exit()
