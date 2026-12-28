// Runs in its own process, not only in its own thread: too much memory in a thread ends the whole site.
// It knows nothing about the storage. It asks for bytes and gives back one PDF for each page.
import { Worker } from 'node:worker_threads'
import { getDocument, PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs'
// Sets globalThis.pdfjsWorker, so pdfjs does not look for this file by its path
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'

const { site, size, firstPage, maxBytes, maxMs, maxPages, maxMemory } = JSON.parse(process.argv[2])

// Unpacked bytes are not in the memory that V8 limits: 12 MB can become many GB. This thread also looks while pdfjs
// is busy. It ends the process too when the site is gone, because nobody else would stop it then
new Worker(
  `const { site, maxMemory } = require('node:worker_threads').workerData
  setInterval(() => {
    if (process.memoryUsage.rss() > maxMemory) process.kill(process.pid, 'SIGUSR2') // Not SIGKILL: that is what the system sends
    if (process.ppid !== site) process.kill(process.pid, 'SIGKILL')
  }, 50)`,
  { eval: true, workerData: { site, maxMemory } }
)

// A stop of the server reaches this process first. If it ended now, a good book would look damaged
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {})

process.send({ type: 'started' }) // From here on, an error is a problem of the file

const MAX_READS = 8
/** A picture can have 500 MB. In pieces, the site never holds more than 8 of them */
const READ_BYTES = 4 * 1024 * 1024
const MAX_WAITING_PAGES = 4

const answers = new Map()
let nextId = 0
/** Asks the site, and waits for its answer */
const ask = (message) =>
  new Promise((resolve) => {
    answers.set(++nextId, resolve)
    process.send({ ...message, id: nextId })
  })
process.on('message', ({ id, bytes }) => {
  answers.get(id)(bytes)
  answers.delete(id)
})

/** Never returns */
const end = (message) => new Promise(() => process.send(message, () => process.exit()))

let bytesRead = 0
let reading = 0
const queue = []
class Range extends PDFDataRangeTransport {
  requestDataRange(begin, end) {
    const whole = { begin, bytes: new Uint8Array(end - begin), missing: end - begin }
    for (let at = begin; at < end; at += READ_BYTES) queue.push({ begin: at, end: Math.min(at + READ_BYTES, end), whole })
    readNext()
  }
}
const range = new Range(size, null)
function readNext() {
  while (reading < MAX_READS && queue.length > 0) void readPiece(queue.shift())
}
async function readPiece({ begin, end, whole }) {
  reading += 1
  bytesRead += end - begin
  whole.bytes.set(await ask({ type: 'read', begin, end }), begin - whole.begin)
  whole.missing -= end - begin
  if (whole.missing === 0) range.onDataRange(whole.begin, whole.bytes)
  reading -= 1
  readNext()
}

const startTime = Date.now()
const pdf = await getDocument({
  range, rangeChunkSize: 65_536, disableAutoFetch: true, disableStream: true, verbosity: 0,
}).promise.catch((error) => end({ type: 'refused', reason: error.name === 'PasswordException' ? 'password' : 'damaged' }))
if (pdf.numPages < 1 || pdf.numPages > maxPages) await end({ type: 'refused', reason: 'damaged' })
await ask({ type: 'opened', pageCount: pdf.numPages }) // The number is saved before the first page is

const bytesForOpening = bytesRead
const saving = []
let bytesWritten = 0 // A picture of all pages is read once, but written for each page
let page = firstPage
for (; page <= pdf.numPages; page++) {
  // Always at least one page, so that every step makes progress
  const full = Math.max(bytesRead - bytesForOpening, bytesWritten) > maxBytes || Date.now() - startTime > maxMs
  if (page > firstPage && full) break
  const bytes = await pdf.extractPages([{ document: null, includePages: [page - 1] }])
  if (!bytes) await end({ type: 'refused', reason: 'damaged' })
  bytesWritten += bytes.length
  saving.push(ask({ type: 'page', page, bytes }))
  if (saving.length >= MAX_WAITING_PAGES) await saving.shift()
}
await Promise.all(saving)
await end({ type: 'done', nextPage: page })
