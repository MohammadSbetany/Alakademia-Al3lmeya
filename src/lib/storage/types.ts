export type ByteRange = { start: number; end: number } // Both bytes are included
export type StoredFile = { body: ReadableStream<Uint8Array<ArrayBuffer>>; size: number } // size: of the whole file

/** The parts of an upload are numbered from 1, without gaps. Each has PART_BYTES, only the last one may be smaller */
export interface BookStorage {
  startUpload(key: string): Promise<string>
  /** Sending a part again replaces it. The answer is the etag of the part */
  putPart(key: string, uploadId: string, part: number, bytes: Uint8Array<ArrayBuffer>): Promise<string>
  /** Fails when a part is missing or is not the one with this etag */
  finishUpload(key: string, uploadId: string, parts: { part: number; etag: string }[]): Promise<void>
  /** No error when the upload does not exist */
  abortUpload(key: string, uploadId: string): Promise<void>
  put(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>
  /** Opens the file at once, so the caller must read or cancel `body` */
  open(key: string, range?: ByteRange): Promise<StoredFile>
  /** Null: the file does not exist */
  size(key: string): Promise<number | null>
  /** No error when the file does not exist */
  remove(key: string): Promise<void>
}

/** The smallest part that S3 accepts */
export const PART_BYTES = 5 * 1024 * 1024

/** `code` is safe for the log: never an address, a key or a path */
export class StorageError extends Error {
  readonly name = 'StorageError'
  // Not `constructor(readonly code)`: Node.js runs the scripts, such as the storage check, without that syntax
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

const KEY = /^[\w-]+(\.[\w-]+)*(\/[\w-]+(\.[\w-]+)*)*$/

/** Refuses keys that could lead outside the folder or the bucket, such as `../x`. Also `a/../b`, which stays inside */
export function checkKey(key: string): string {
  if (!KEY.test(key)) throw new StorageError('BAD_KEY')
  return key
}

/** The parts in order. Throws when a number is missing or there twice */
export function checkParts<P extends { part: number }>(parts: P[]): P[] {
  const sorted = [...parts].sort((a, b) => a.part - b.part)
  if (sorted.length === 0 || sorted.some(({ part }, i) => part !== i + 1)) throw new StorageError('BAD_PARTS')
  return sorted
}

/** Refuses a part that would overwrite the next one, or that S3 would refuse */
export function checkPart(part: number, bytes: Uint8Array): void {
  if (!Number.isInteger(part) || part < 1 || bytes.length < 1 || bytes.length > PART_BYTES) {
    throw new StorageError('BAD_PART')
  }
}

export function checkRange({ start, end }: ByteRange): void {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end) throw new StorageError('BAD_RANGE')
}
