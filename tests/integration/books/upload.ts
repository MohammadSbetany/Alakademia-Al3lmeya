import { finishUpload, savePart, startUpload } from '@/lib/books'
import { PART_BYTES } from '@/lib/storage'
import { codes } from '../academics/world'
import { uploader } from './world'

/** Uploads a file and joins its parts, as the browser does it. Then only the check is missing */
export async function uploadFile(subjectId: string, file: Buffer, fileName = 'book.pdf'): Promise<string> {
  const outcome = await startUpload(await uploader(), { subjectId, fileName, sizeBytes: file.length })
  if (!outcome.success) throw new Error(codes(outcome))
  const { uploadId } = outcome.data
  for (let part = 1; (part - 1) * PART_BYTES < file.length; part++) {
    const saved = await savePart(uploadId, part, new Uint8Array(file.subarray((part - 1) * PART_BYTES, part * PART_BYTES)))
    if (!saved.success) throw new Error(codes(saved))
  }
  const joined = await finishUpload(uploadId)
  if (!joined.success) throw new Error(codes(joined))
  return uploadId
}
