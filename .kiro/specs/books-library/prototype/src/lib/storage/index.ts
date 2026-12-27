import { createLocalStorage } from './local'
import { createS3Storage } from './s3'
import type { BookStorage } from './types'
export * from './types'

let storage: BookStorage | undefined
export function bookStorage(): BookStorage {
  const e = process.env // The real code reads the checked `env`
  return (storage ??= e.STORAGE_DRIVER === 's3'
    ? createS3Storage({ endpoint: e.S3_ENDPOINT!, region: e.S3_REGION!, bucket: e.S3_BUCKET!, accessKeyId: e.S3_ACCESS_KEY_ID!, secretAccessKey: e.S3_SECRET_ACCESS_KEY! })
    : createLocalStorage(e.STORAGE_LOCAL_DIR ?? '.storage'))
}
