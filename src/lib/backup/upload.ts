import { Encrypter } from 'age-encryption'
import { PART_BYTES, type BookStorage } from '@/lib/storage'

type Bytes = Uint8Array<ArrayBuffer>
type Upload = { key: string; id: string; parts: { part: number; etag: string }[] }
export type EncryptedUpload = {
  bytes: number
  /** Before this, no file has its name. In the order of the keys */
  finish: () => Promise<void>
  abort: () => Promise<void>
}

/**
 * Encrypts a stream for the public key and sends it to the storage, under one or more names. Only two parts are in memory.
 * The caller decides at the end whether the files get their names. When this throws, nothing is left.
 */
export async function sendEncrypted(
  storage: BookStorage, keys: string[], publicKey: string, plain: ReadableStream<Uint8Array>
): Promise<EncryptedUpload> {
  const uploads: Upload[] = []
  // The key of the server may be too weak for this. Then the storage removes the parts itself, after some days
  const abort = async () => void (await Promise.allSettled(uploads.map(({ key, id }) => storage.abortUpload(key, id))))
  try {
    for (const key of keys) uploads.push({ key, id: await storage.startUpload(key), parts: [] })
    const encrypter = new Encrypter()
    encrypter.addRecipient(publicKey)
    let bytes = 0
    let part = 0
    for await (const data of inParts(await encrypter.encrypt(plain))) {
      part += 1
      bytes += data.length
      for (const { key, id, parts } of uploads) parts.push({ part, etag: await storage.putPart(key, id, part, data) })
    }
    const finish = async () => {
      for (const { key, id, parts } of uploads) await storage.finishUpload(key, id, parts)
    }
    return { bytes, finish, abort }
  } catch (error) {
    await plain.cancel().catch(() => {}) // Closes the file or the program, when nothing reads it any more
    await abort()
    throw error
  }
}

/** The same bytes in pieces of PART_BYTES. Only the last one can be smaller */
export async function* inParts(stream: ReadableStream<Uint8Array>): AsyncGenerator<Bytes> {
  let part = new Uint8Array(PART_BYTES)
  let used = 0
  for await (let chunk of stream) {
    while (chunk.length > 0) {
      const piece = chunk.subarray(0, PART_BYTES - used)
      part.set(piece, used)
      used += piece.length
      chunk = chunk.subarray(piece.length)
      if (used < PART_BYTES) continue
      yield part
      part = new Uint8Array(PART_BYTES)
      used = 0
    }
  }
  if (used > 0) yield part.subarray(0, used)
}
