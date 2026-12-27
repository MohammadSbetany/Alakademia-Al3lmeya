import { z } from 'zod'
import { fail, type Outcome } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { db } from '@/lib/db'
import { hasSubject } from '@/lib/db/queries/question-imports'
import { answer, answerTo, forbidden } from '@/lib/http/save-route'
import { deleteOldPreviews, MAX_FILE_BYTES, prepareImport } from '@/lib/question-import'
import { hasOwnOrigin } from '@/lib/security'

/** Null: larger than 10 MB. It counts the bytes itself and stops at the limit, because a stream has no known size */
async function readFile(request: Request): Promise<Buffer | null> {
  if (Number(request.headers.get('content-length')) > MAX_FILE_BYTES) return null
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    size += part.length
    if (size > MAX_FILE_BYTES) return null
    parts.push(part)
  }
  return Buffer.concat(parts)
}

/** Only for showing: without a folder, and without signs that hide a part of the name. The content decides the type */
function shownName(header: string | null): string {
  let name = ''
  try {
    name = decodeURIComponent(header ?? '')
  } catch {
    // Not encoded by our page
  }
  const clean = name.replace(/^.*[\\/]/s, '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()
  return [...clean].slice(0, 200).join('') || 'Word'
}

/** One file can need 130 MB of memory while it is read. Without a limit, one admin could stop the whole site */
const MAX_AT_ONCE = 3
const reading = new Map<string, number>()

/** Null: this admin has too many uploads that are not finished */
async function oneOfFew<T>(adminId: string, read: () => Promise<T>): Promise<T | null> {
  const others = reading.get(adminId) ?? 0
  if (others >= MAX_AT_ONCE) return null
  reading.set(adminId, others + 1)
  try {
    return await read()
  } finally {
    const left = reading.get(adminId)! - 1
    if (left > 0) reading.set(adminId, left)
    else reading.delete(adminId)
  }
}

/** Reads a Word file and saves only its preview (6.12). A route, because a Server Action accepts only 1 MB */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return forbidden()

  const id = z.uuid().safeParse((await params).id)
  // Another site cannot send this type without asking first
  const isFile = request.headers.get('content-type') === 'application/octet-stream'
  if (!id.success || !isFile) return answer(fail('academics.staleData'))
  return answerTo('Reading a Word file failed:', async (): Promise<Outcome<{ previewId: string }>> => {
    if (!(await hasSubject(db, id.data))) return fail('academics.staleData')
    const admin = ctx.actor
    const outcome = await oneOfFew(admin.id, async () => {
      const file = await readFile(request)
      if (!file) return fail('questionImport.tooLarge')
      const now = new Date()
      await deleteOldPreviews(now)
      const fileName = shownName(request.headers.get('x-file-name'))
      return prepareImport(admin, { subjectId: id.data, fileName, file }, now)
    })
    return outcome ?? fail('auth.busy')
  })
}
