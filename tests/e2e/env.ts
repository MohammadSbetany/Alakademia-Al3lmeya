import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkTestDatabase } from '../integration/setup/test-db'

const DEFAULT_URL = 'postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_e2e'

/** Never alakademia_dev: the name must start with alakademia_test */
export function e2eDatabase() {
  return checkTestDatabase(process.env.E2E_DATABASE_URL || DEFAULT_URL)
}

export function e2eEnv(): Record<string, string> {
  return {
    DATABASE_URL: e2eDatabase().url,
    HMAC_SECRET: 'only-for-tests-'.padEnd(32, 'x'),
    TRUSTED_IP_HEADER: 'x-real-ip',
    NODE_ENV: 'production',
    STORAGE_DRIVER: 'local',
    // The same folder in every process of a run, and another one for each database
    STORAGE_LOCAL_DIR: join(tmpdir(), `${e2eDatabase().name}_storage`),
  }
}
