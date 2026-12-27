import { env, type StorageEnv } from '@/lib/config/env'
import { createLocalStorage } from './local'
import { createS3Storage } from './s3'
import type { BookStorage } from './types'

export { checkAddOnlyStorage, checkStorage } from './check'
export { PART_BYTES, StorageError, type BookStorage, type ByteRange, type StoredFile } from './types'

let storage: BookStorage | undefined

/** The storage of the configuration. Read when used, so the build does not need the variables */
export function bookStorage(): BookStorage {
  return (storage ??= createStorage(env))
}

/** Also for the storage of the backups, which has its own settings */
export function createStorage(config: Readonly<StorageEnv>): BookStorage {
  if (config.STORAGE_DRIVER === 'local') return createLocalStorage(config.STORAGE_LOCAL_DIR)
  // parseEnv() and parseStorageEnv() make sure that all five exist
  return createS3Storage({
    endpoint: config.S3_ENDPOINT!,
    region: config.S3_REGION!,
    bucket: config.S3_BUCKET!,
    accessKeyId: config.S3_ACCESS_KEY_ID!,
    secretAccessKey: config.S3_SECRET_ACCESS_KEY!,
  })
}
