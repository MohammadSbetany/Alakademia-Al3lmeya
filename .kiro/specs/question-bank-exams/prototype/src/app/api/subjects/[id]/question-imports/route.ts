import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { db } from '@/lib/db'
import { answer, forbidden } from '@/lib/http/save-route'
import { deleteOldPreviews, prepareImport } from '@/lib/question-import/operations'
import { MAX_FILE_BYTES } from '@/lib/question-import/read-docx'
import { hasOwnOrigin } from '@/lib/security/origin'

/** Null: larger than 10 MB. It counts the bytes itself and stops reading at the limit */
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

/** Only for showing. The type is decided by the content */
function shownName(header: string | null): string {
  let name = ''
  try { name = decodeURIComponent(header ?? '') } catch { /* Not encoded by our page */ }
  return name.replace(/^.*[\\/]/s, '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 200) || 'Word'
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return forbidden()
  const id = z.uuid().safeParse((await params).id)
  const isFile = request.headers.get('content-type') === 'application/octet-stream' // Another site cannot send it without asking first
  if (!id.success || !isFile || !(await db.subject.findUnique({ where: { id: id.data } }))) return answer(fail('academics.staleData'))
  const file = await readFile(request)
  if (!file) return answer(fail('questionImport.tooLarge'))
  await deleteOldPreviews(ctx.clock())
  return answer(await prepareImport(ctx.actor, { subjectId: id.data, fileName: shownName(request.headers.get('x-file-name')), file }, ctx.clock()))
}
