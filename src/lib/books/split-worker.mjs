// Runs in its own thread: a damaged PDF can neither stop the site nor keep it busy.
// It knows nothing about the storage. It asks for bytes and gives back one PDF for each page.
import { parentPort, workerData } from 'node:worker_threads'
import { getDocument, PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs'
// Sets globalThis.pdfjsWorker. Without it pdfjs looks for this file by its path, and fails in the built site
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'

parentPort.postMessage({ type: 'started' }) // From here on, an error is a problem of the file

const { size, firstPage, maxBytes, maxMs } = workerData
const MAX_READS = 8
const MAX_WAITING_PAGES = 4

const answers = new Map()
let nextId = 0
/** Asks the main thread, and waits for its answer */
const ask = (message) =>
  new Promise((resolve) => {
    answers.set(++nextId, resolve)
    parentPort.postMessage({ ...message, id: nextId }, message.bytes ? [message.bytes.buffer] : [])
  })
parentPort.on('message', ({ id, bytes }) => {
  answers.get(id)(bytes)
  answers.delete(id)
})

function end(message) {
  parentPort.postMessage(message)
  process.exit() // Only this thread
}

let bytesRead = 0
let reading = 0
const queue = []
class Range extends PDFDataRangeTransport {
  requestDataRange(begin, end) {
    queue.push({ begin, end })
    readNext()
  }
}
const range = new Range(size, null)
async function readNext() {
  if (reading >= MAX_READS || queue.length === 0) return
  reading += 1
  const { begin, end } = queue.shift()
  bytesRead += end - begin
  range.onDataRange(begin, await ask({ type: 'read', begin, end }))
  reading -= 1
  readNext()
}

const startTime = Date.now()
const pdf = await getDocument({
  range, rangeChunkSize: 65_536, disableAutoFetch: true, disableStream: true, verbosity: 0,
}).promise.catch((error) => end({ type: 'refused', reason: error.name === 'PasswordException' ? 'password' : 'damaged' }))
if (pdf.numPages < 1) end({ type: 'refused', reason: 'damaged' })
await ask({ type: 'opened', pageCount: pdf.numPages }) // The number is saved before the first page is

const bytesForOpening = bytesRead
const saving = []
let page = firstPage
for (; page <= pdf.numPages; page++) {
  // Always at least one page, so that every step makes progress
  const full = bytesRead - bytesForOpening > maxBytes || Date.now() - startTime > maxMs
  if (page > firstPage && full) break
  const bytes = await pdf.extractPages([{ document: null, includePages: [page - 1] }])
  if (!bytes) end({ type: 'refused', reason: 'damaged' })
  saving.push(ask({ type: 'page', page, bytes }))
  if (saving.length >= MAX_WAITING_PAGES) await saving.shift()
}
await Promise.all(saving)
end({ type: 'done', nextPage: page })
