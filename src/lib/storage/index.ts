import { env } from '@/lib/config/env'
import { createLocalStorage } from './local'
import { createS3Storage } from './s3'
import type { BookStorage } from './types'

export { checkAddOnlyStorage, checkStorage } from './check'
export { PART_BYTES, StorageError, type BookStorage, type ByteRange, type StoredFile } from './types'

let storage: BookStorage | undefined

/** The storage of the configuration. Read when used, so the build does not need the variables */
export function bookStorage(): BookStorage {
  return (storage ??= createStorage())
}

function createStorage(): BookStorage {
  if (env.STORAGE_DRIVER === 'local') return createLocalStorage(env.STORAGE_LOCAL_DIR)
  // parseEnv() makes sure that all five exist
  return createS3Storage({
    endpoint: env.S3_ENDPOINT!,
    region: env.S3_REGION!,
    bucket: env.S3_BUCKET!,
    accessKeyId: env.S3_ACCESS_KEY_ID!,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
  })
}
