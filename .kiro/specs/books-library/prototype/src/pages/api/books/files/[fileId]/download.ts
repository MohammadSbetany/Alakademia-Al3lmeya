import type { NextApiRequest, NextApiResponse } from 'next'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { z } from 'zod'
import { validateSession } from '@/lib/auth'
import { fileAccess } from '@/lib/books/access'
import { attachment, downloadName, parseRange } from '@/lib/books/delivery'
import { originalKey } from '@/lib/books/keys'
import { PRIVATE, problemStatus, type Problem } from '@/lib/books/responses'
import { db } from '@/lib/db'
import { findNameFacts } from '@/lib/db/queries/books'
import { logUnexpectedError } from '@/lib/security/log-error'
import { bookStorage, type StoredFile } from '@/lib/storage'

// In the Pages Router, because route handlers of Next.js remove Content-Length.
// Without it Chrome does not continue a download after a lost connection.
export const config = { api: { responseLimit: false } }

const PAGE: Record<Problem, string> = {
  session: '/login?expired=1', forbidden: '/403', hidden: '/books/problem?reason=hidden',
  updated: '/books/problem?reason=updated', storage: '/books/problem?reason=storage',
}

export default async function handler(request: NextApiRequest, response: NextApiResponse) {
  const { range, 'if-range': ifRange } = request.headers
  for (const [name, value] of Object.entries(PRIVATE)) response.setHeader(name, value)
  // A person who tapped the link gets a page. A browser that continues a download gets only a status,
  // because it would write a page into the PDF
  const refuse = (reason: Problem) => (range ? response.status(problemStatus(reason)).end() : response.redirect(303, PAGE[reason]))

  if (request.method !== 'GET' && request.method !== 'HEAD') return response.status(405).end()
  const user = request.cookies.session ? await validateSession(request.cookies.session) : null
  if (!user) return refuse('session')
  const id = z.uuid().safeParse(request.query.fileId)
  if (!id.success) return refuse('forbidden')
  const access = await fileAccess(user, id.data)
  if (!access.ok) return refuse(access.reason)

  const size = access.file.sizeBytes
  const etag = `"${id.data}"`
  const part = parseRange(range ?? null, typeof ifRange === 'string' ? ifRange : null, etag, size)
  if (part === 'unsatisfiable') return response.status(416).setHeader('content-range', `bytes */${size}`).end()
  const { start, end } = part ?? { start: 0, end: size - 1 }

  const facts = (await findNameFacts(db, id.data))!
  const years = facts.startYear && `${facts.startYear.startDate.getUTCFullYear()}-${facts.startYear.endDate.getUTCFullYear()}`
  const name = downloadName(facts.title ?? `كتاب ${facts.subject.name}`, years) // messages.books.defaultTitle

  let file: StoredFile
  try {
    file = await bookStorage().open(originalKey(id.data), { start, end })
  } catch (error) {
    logUnexpectedError(`Book storage, file ${id.data}`, error)
    return refuse('storage')
  }
  response.writeHead(part ? 206 : 200, {
    'content-type': 'application/pdf', 'content-length': end - start + 1, 'content-disposition': attachment(name),
    etag, 'accept-ranges': 'bytes', ...(part && { 'content-range': `bytes ${start}-${end}/${size}` }),
  })
  if (request.method === 'HEAD') return void (await file.body.cancel(), response.end())
  // Also ends the stream of the storage when the browser goes away
  await pipeline(Readable.fromWeb(file.body as ReadableStream), response).catch(() => {})
}
