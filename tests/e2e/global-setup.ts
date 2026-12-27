import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { recreateDatabase } from '../integration/setup/test-db'
import { e2eDatabase, e2eEnv } from './env'

// A new database with the accounts of the development seed, for every run.
// The server is already started, but it connects only when a test opens a page.
export default async function globalSetup() {
  await recreateDatabase(e2eDatabase().url)
  rmSync(e2eEnv().STORAGE_LOCAL_DIR, { recursive: true, force: true })

  const run = (args: string[], env: Record<string, string>) =>
    execFileSync(process.execPath, args, { env: { ...process.env, ...env }, stdio: 'pipe' })

  // prisma.config.ts does not load .env when DATABASE_URL is set
  run(['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { ...e2eEnv(), CHECKPOINT_DISABLE: '1' })
  // Without --env-file, so .env is not read. The seed refuses production.
  run(['--import', './scripts/register-ts.mjs', 'scripts/dev-seed.ts'], { ...e2eEnv(), NODE_ENV: 'development' })
}
