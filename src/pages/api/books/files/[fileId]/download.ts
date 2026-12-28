import type { NextApiRequest, NextApiResponse, PageConfig } from 'next'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { changeInput, yearName } from '@/lib/academics'
import { SESSION_COOKIE, validateSession } from '@/lib/auth'
import {
  attachment, downloadName, fileAccess, originalKey, parseRange, PRIVATE_HEADERS, PROBLEM_STATUS, type Problem,
} from '@/lib/books'
import { db } from '@/lib/db'
import { findNameFacts } from '@/lib/db/queries/books'
import { fillText, messages } from '@/lib/i18n'
import { logUnexpectedError } from '@/lib/security'
import { bookStorage, StorageError } from '@/lib/storage'

// The original file of a book. The only file in the Pages Router, because a route of the App Router loses its
// Content-Length. Without it, Chrome does not continue a download after a lost connection.
export const config: PageConfig = { api: { responseLimit: false, bodyParser: false } }

type Refusal = Problem | 'session'
const STATUS: Record<Refusal, number> = { ...PROBLEM_STATUS, session: 401 }
const PAGE: Record<Refusal, string> = {
  session: '/login?expired=1',
  forbidden: '/403',
  hidden: '/books/problem?reason=hidden',
  updated: '/books/problem?reason=updated',
  storage: '/books/problem?reason=storage',
}

export default async function handler(request: NextApiRequest, response: NextApiResponse) {
  for (const [name, value] of Object.entries(PRIVATE_HEADERS)) response.setHeader(name, value)
  // A person who pressed the link gets a page. A browser that continues a download gets only a status,
  // because it would write a page into the PDF
  const refuse = (reason: Refusal) =>
    request.headers.range ? response.status(STATUS[reason]).end() : response.redirect(303, PAGE[reason])

  if (request.method !== 'GET' && request.method !== 'HEAD') return response.status(405).end()
  try {
    // requireAuth() works only in the App Router
    const token = request.cookies[SESSION_COOKIE]
    const user = token ? await validateSession(token) : null
    if (!user) return refuse('session')
    const id = changeInput.id.safeParse(request.query.fileId)
    if (!id.success) return refuse('forbidden')
    const access = await fileAccess(user, id.data)
    if (!access.ok) return refuse(access.reason)
    await send(request, response, access.file)
  } catch (error) {
    logUnexpectedError(`Book storage, download of file ${changeInput.id.safeParse(request.query.fileId).data}`, error)
    if (response.headersSent) response.destroy() // The browser sees that the file is not complete
    else refuse('storage')
  }
}

/** Only after fileAccess() */
async function send(request: NextApiRequest, response: NextApiResponse, { id, sizeBytes }: { id: string; sizeBytes: number }) {
  // The content of a file never changes
  const etag = `"${id}"`
  const { range = null, 'if-range': ifRange } = request.headers
  const part = parseRange(range, ifRange?.toString() ?? null, etag, sizeBytes)
  if (part === 'unsatisfiable') {
    return response.status(416).setHeader('Content-Range', `bytes */${sizeBytes}`).end()
  }
  const { start, end } = part ?? { start: 0, end: sizeBytes - 1 }
  const facts = await findNameFacts(db, id)
  if (!facts) throw new Error('The file has no name')
  const title = facts.title ?? fillText(messages.books.defaultTitle, { subject: facts.subject })
  const headers = {
    'Content-Type': 'application/pdf',
    'Content-Length': end - start + 1,
    'Content-Disposition': attachment(downloadName(title, facts.startYear && yearName(facts.startYear))),
    'Accept-Ranges': 'bytes',
    ETag: etag,
    ...(part && { 'Content-Range': `bytes ${start}-${end}/${sizeBytes}` }),
  }
  const status = part ? 206 : 200
  if (request.method === 'HEAD') return response.writeHead(status, headers).end()

  const { body, size } = await bookStorage().open(originalKey(id), { start, end })
  if (size !== sizeBytes) {
    await body.cancel()
    throw new StorageError('WRONG_SIZE')
  }
  // The browser left already. pipeline() would wait for it, and the file would stay open
  if (response.destroyed) return body.cancel()
  response.writeHead(status, headers)
  try {
    // Also closes the file of the storage when the browser goes away
    await pipeline(Readable.fromWeb(body as ReadableStream), response)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error
  }
}
