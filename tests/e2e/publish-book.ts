// Publishes a file as the pages of admin do it, to prepare a test. The environment is the one of the built site.
// node --import ./scripts/register-ts.mjs tests/e2e/publish-book.ts <subjectId> <file> [<editionId to replace>]
import { open } from 'node:fs/promises'
import { basename } from 'node:path'
import { bookVersion, checkUpload, finishUpload, publishUpload, savePart, startUpload } from '@/lib/books'
import { db } from '@/lib/db'
import { editionsOf } from '@/lib/db/queries/books'
import { PART_BYTES } from '@/lib/storage'
import { runScript } from '../../scripts/run-script'

type Result<T> = { success: true; data: T } | { success: false }
const done = <T>(outcome: Result<T>): T => {
  if (!outcome.success) throw new Error(JSON.stringify(outcome))
  return outcome.data
}

void runScript(async () => {
  const [subjectId, path, editionId] = process.argv.slice(2)
  const admin = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' }, select: { id: true } })
  const file = await open(path)
  const { size } = await file.stat()
  const { uploadId } = done(await startUpload(admin.id, { subjectId, fileName: basename(path), sizeBytes: size }))
  for (let part = 1; (part - 1) * PART_BYTES < size; part++) {
    const bytes = new Uint8Array(Math.min(PART_BYTES, size - (part - 1) * PART_BYTES))
    await file.read(bytes, 0, bytes.length, (part - 1) * PART_BYTES)
    done(await savePart(uploadId, part, bytes))
  }
  await file.close()
  done(await finishUpload(uploadId))
  let checked
  do checked = done(await checkUpload(uploadId))
  while (checked.pagesReady < checked.pageCount)
  const ctx = { actor: { id: admin.id, role: 'ADMIN' as const }, ipAddress: null, clock: () => new Date() }
  const version = bookVersion(await editionsOf(db, [subjectId]))
  const target = editionId ? { kind: 'replace' as const, editionId } : { kind: 'first' as const, title: null }
  done(await publishUpload(ctx, { subjectId, version, uploadId, target }))
})
