import { env } from '@/lib/config/env'
import { createLocalStorage } from './local'
import type { BookStorage } from './types'

export { PART_BYTES, StorageError, type BookStorage, type ByteRange, type StoredFile } from './types'

let storage: BookStorage | undefined

/** The storage of the configuration. Read when used, so the build does not need the variables */
export function bookStorage(): BookStorage {
  if (storage) return storage
  if (env.STORAGE_DRIVER !== 'local') throw new Error('The S3 driver comes with task 3')
  return (storage = createLocalStorage(env.STORAGE_LOCAL_DIR))
}
