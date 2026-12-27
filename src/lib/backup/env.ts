import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { Encrypter } from 'age-encryption'
import { parseStorageEnv, type StorageEnv } from '@/lib/config/env'
import { readAddress, Refusal } from '@/lib/operations/deploy-database'
import { pgEnvironment } from './postgres'

export type Env = Record<string, string | undefined>
export type BackupEnv = { databaseUrl: string; publicKey: string; backups: StorageEnv; books: StorageEnv }

/** The settings of `npm run backup`. The site itself does not need them. The errors never have a value */
export function readBackupEnv(env: Env): BackupEnv {
  const { url } = readAddress('BACKUP_DATABASE_URL', env.BACKUP_DATABASE_URL)
  pgEnvironment(url) // Refuses an address that pg_dump could not use
  const publicKey = readPublicKey(env.BACKUP_PUBLIC_KEY)
  const backups = readStorage({
    // Like on a real server: no setting has a default, and a folder needs its full path
    NODE_ENV: 'production',
    STORAGE_DRIVER: env.BACKUP_DRIVER,
    STORAGE_LOCAL_DIR: env.BACKUP_LOCAL_DIR,
    S3_ENDPOINT: env.BACKUP_S3_ENDPOINT,
    S3_REGION: env.BACKUP_S3_REGION,
    S3_BUCKET: env.BACKUP_S3_BUCKET,
    S3_ACCESS_KEY_ID: env.BACKUP_S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: env.BACKUP_S3_SECRET_ACCESS_KEY,
  }, (problem) => problem.replaceAll(/\bSTORAGE_/g, 'BACKUP_').replaceAll(/\bS3_/g, 'BACKUP_S3_'))
  const books = readStorage(env)
  if (isSameStorage(backups, books)) throw new Refusal('the backups need another storage than the books')
  return { databaseUrl: url, publicKey, backups, books }
}

function readPublicKey(value = ''): string {
  if (!value) throw new Refusal('BACKUP_PUBLIC_KEY is missing')
  if (/^AGE-SECRET-KEY/i.test(value)) {
    throw new Refusal('BACKUP_PUBLIC_KEY has the private key, which must never be on this server. Use the public one, age1...')
  }
  try {
    new Encrypter().addRecipient(value)
  } catch {
    throw new Refusal('BACKUP_PUBLIC_KEY must be the public key of a pair of age: age1...')
  }
  return value
}

function readStorage(source: Env, rename = (problem: string) => problem): StorageEnv {
  const result = parseStorageEnv(source)
  if (!result.success) throw new Refusal(result.problems.map(rename).join('; '))
  return result.data
}

/** One mistake or one thief must not destroy the books and their backup together (6.3) */
function isSameStorage(a: StorageEnv, b: StorageEnv): boolean {
  if (a.STORAGE_DRIVER !== b.STORAGE_DRIVER) return false
  if (a.STORAGE_DRIVER === 's3') {
    return a.S3_BUCKET === b.S3_BUCKET && a.S3_ENDPOINT!.toLowerCase() === b.S3_ENDPOINT!.toLowerCase()
  }
  const [one, two] = [realFolder(a.STORAGE_LOCAL_DIR), realFolder(b.STORAGE_LOCAL_DIR)]
  return isInside(one, two) || isInside(two, one)
}

const isInside = (folder: string, parent: string) => folder === parent || folder.startsWith(parent.replace(/\/?$/, '/'))

/** Without links. The end of the path may not exist yet */
function realFolder(folder: string): string {
  const full = path.resolve(folder)
  return existsSync(full) ? realpathSync.native(full) : path.join(realFolder(path.dirname(full)), path.basename(full))
}
