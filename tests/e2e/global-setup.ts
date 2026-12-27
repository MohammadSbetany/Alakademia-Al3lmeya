import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { promisify } from 'node:util'
import { recreateDatabase } from '../integration/setup/test-db'
import { startS3Server } from '../integration/storage/s3-server'
import { e2eDatabase, e2eEnv, e2eStorage, HTTPS_PORT, PORT, S3_PORT } from './env'
import { startHttpsProxy } from './https-proxy'

// A new database with the accounts of the development seed, for every run.
// The server is already started. It has checked the database of the run before, if there was one, and its connection is still open.
export default async function globalSetup() {
  await recreateDatabase(e2eDatabase().url, undefined, { force: true })
  rmSync(e2eEnv().STORAGE_LOCAL_DIR, { recursive: true, force: true })

  // Both run in this process until the tests are over
  const s3 = e2eStorage() === 's3' ? await startS3Server(S3_PORT) : null
  const stopProxy = await startHttpsProxy(HTTPS_PORT, PORT)

  // Not execFileSync: the seed saves a book, and the S3 server of this process must be able to answer
  const run = (args: string[], env: Record<string, string>) =>
    promisify(execFile)(process.execPath, args, { env: { ...process.env, ...env } })

  // prisma.config.ts does not load .env when DATABASE_URL is set
  await run(['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { ...e2eEnv(), CHECKPOINT_DISABLE: '1' })
  // Without --env-file, so .env is not read. The seed refuses production.
  await run(['--import', './scripts/register-ts.mjs', 'scripts/dev-seed.ts'], { ...e2eEnv(), NODE_ENV: 'development' })

  return async () => {
    await stopProxy()
    await s3?.stop()
  }
}
