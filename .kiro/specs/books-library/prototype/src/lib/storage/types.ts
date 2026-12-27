export type ByteRange = { start: number; end: number } // Both bytes are included
export type StoredFile = { body: ReadableStream<Uint8Array<ArrayBuffer>>; size: number } // size: of the whole file
export interface BookStorage {
  startUpload(key: string): Promise<string>
  putPart(key: string, uploadId: string, part: number, bytes: Uint8Array<ArrayBuffer>): Promise<string>
  finishUpload(key: string, uploadId: string, parts: { part: number; etag: string }[]): Promise<void>
  abortUpload(key: string, uploadId: string): Promise<void>
  put(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>
  open(key: string, range?: ByteRange): Promise<StoredFile>
  size(key: string): Promise<number | null>
  remove(key: string): Promise<void>
}
export const PART_BYTES = 5 * 1024 * 1024
/** `code` is safe for the log: no address, key or file name of a person */
export class StorageError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}
