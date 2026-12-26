import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEnv } from '@/lib/config/env'

const DATABASE_URL = 'postgresql://someone:db-password@localhost:5432/alakademia_test'
const HMAC_SECRET = 'x'.repeat(32)
const valid = { DATABASE_URL, HMAC_SECRET }

function errorFor(source: Record<string, string | undefined>): string {
  const result = parseEnv(source)
  if (result.success) throw new Error('expected the environment to be refused')
  return result.error
}

describe('parseEnv', () => {
  it('accepts the app settings without any ADMIN_* variable', () => {
    expect(parseEnv(valid).success).toBe(true)
  })

  it.each([undefined, ''])('refuses a missing DATABASE_URL (%j)', (value) => {
    expect(errorFor({ ...valid, DATABASE_URL: value })).toContain('DATABASE_URL is missing')
  })

  it('refuses a DATABASE_URL that is not PostgreSQL', () => {
    expect(errorFor({ ...valid, DATABASE_URL: 'mysql://localhost/x' })).toContain('DATABASE_URL')
  })

  it.each([undefined, ''])('refuses a missing HMAC_SECRET (%j)', (value) => {
    expect(errorFor({ ...valid, HMAC_SECRET: value })).toContain('HMAC_SECRET is missing')
  })

  it('refuses an HMAC_SECRET of 31 characters', () => {
    expect(errorFor({ ...valid, HMAC_SECRET: 'x'.repeat(31) })).toContain(
      'HMAC_SECRET must be at least 32 characters'
    )
  })

  // Every query would fail, with status 500 on every page. A password with # or / needs %23 or %2F
  it.each(['postgresql://', 'postgresql://someone:db#password@localhost/x', 'postgresql://localhost:port/x'])(
    'refuses a DATABASE_URL that is not a valid URL (%#)',
    (value) => {
      const error = errorFor({ ...valid, DATABASE_URL: value })
      expect(error).toContain('DATABASE_URL')
      expect(error).not.toContain('someone')
    }
  )

  // Reading such a header throws, so nobody could log in
  it.each(['x real ip', 'x-real-ip:', 'x-real-ip, cf-connecting-ip', 'عنوان'])(
    'refuses a TRUSTED_IP_HEADER that cannot be the name of a header (%s)',
    (value) => {
      expect(errorFor({ ...valid, TRUSTED_IP_HEADER: value })).toContain('TRUSTED_IP_HEADER must be')
    }
  )

  it('names every bad variable at once', () => {
    const error = errorFor({})
    expect(error).toContain('DATABASE_URL')
    expect(error).toContain('HMAC_SECRET')
  })

  it.each([undefined, ''])('defaults NODE_ENV to development (%j)', (value) => {
    const result = parseEnv({ ...valid, NODE_ENV: value })
    expect(result.success && result.data.NODE_ENV).toBe('development')
  })

  it('treats an empty TRUSTED_IP_HEADER as not set', () => {
    const result = parseEnv({ ...valid, TRUSTED_IP_HEADER: '' })
    expect(result.success && result.data.TRUSTED_IP_HEADER).toBeUndefined()
  })

  it('never puts a value in the error', () => {
    const error = errorFor({
      DATABASE_URL: 'mysql://someone:db-password@localhost/x',
      HMAC_SECRET: 'short-secret',
      NODE_ENV: 'staging-value',
    })
    expect(error).not.toContain('db-password')
    expect(error).not.toContain('short-secret')
    expect(error).not.toContain('staging-value')
  })
})

describe('the built server', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url))

  it('exits with code 1 when HMAC_SECRET is missing', async () => {
    expect(existsSync(`${root}/.next/BUILD_ID`), 'run `npm run build` first').toBe(true)

    const server = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', '--port', '0'],
      {
        cwd: root,
        // Set but empty, so Next.js does not fill it in from a local .env file
        env: { ...process.env, NODE_ENV: 'production', DATABASE_URL, HMAC_SECRET: '' },
      }
    )
    let output = ''
    server.stdout.on('data', (chunk) => (output += chunk))
    server.stderr.on('data', (chunk) => (output += chunk))

    const stopIfStillRunning = setTimeout(() => server.kill('SIGKILL'), 20_000)
    const code = await new Promise((resolve) => server.on('close', resolve))
    clearTimeout(stopIfStillRunning)

    expect(code).toBe(1)
    expect(output).toContain('HMAC_SECRET is missing')
    expect(output).not.toContain('db-password')
  }, 30_000)
})
