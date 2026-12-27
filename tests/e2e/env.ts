import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkTestDatabase } from '../integration/setup/test-db'
import { s3Config, s3Variables } from '../integration/storage/s3-server'

const DEFAULT_URL = 'postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_e2e'

// E2E_PORT, when something else uses 3100
export const PORT = Number(process.env.E2E_PORT || 3100)
/** The HTTPS proxy in front of the site, for WebKit */
export const HTTPS_PORT = PORT + 1000
/** The test S3 server */
export const S3_PORT = PORT + 2000

/** E2E_STORAGE=s3 runs the site with the test S3 server. Without it, the local driver */
export function e2eStorage(): 'local' | 's3' {
  const driver = process.env.E2E_STORAGE || 'local'
  if (driver !== 'local' && driver !== 's3') throw new Error('E2E_STORAGE must be local or s3')
  return driver
}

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
    ...(e2eStorage() === 's3' && s3Variables(s3Config(S3_PORT))),
    // The same folder in every process of a run, and another one for each database
    STORAGE_LOCAL_DIR: join(tmpdir(), `${e2eDatabase().name}_storage`),
  }
}
