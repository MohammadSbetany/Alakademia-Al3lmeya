import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dropDatabase, recreateDatabase, templateDatabase, testDatabase } from './test-db'

const root = fileURLToPath(new URL('../../..', import.meta.url))

// Runs once per test run: migrates the template that every test file is copied from
export async function setup() {
  const template = templateDatabase()
  await recreateDatabase(template.url)
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    cwd: root,
    // prisma.config.ts does not load .env when DATABASE_URL is set
    env: { ...process.env, DATABASE_URL: template.url, CHECKPOINT_DISABLE: '1' },
    stdio: 'pipe',
  })
}

export async function teardown() {
  await dropDatabase(testDatabase().url)
  await dropDatabase(templateDatabase().url)
}
