import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEnv, parseStorageEnv } from '@/lib/config/env'
import { startBuiltServer } from '../../integration/setup/built-server'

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

  it.each([
    [undefined, []],
    ['', []],
    ['a'.repeat(32), ['a'.repeat(32)]],
    [`${'a'.repeat(32)},${'b'.repeat(40)}`, ['a'.repeat(32), 'b'.repeat(40)]],
  ])('reads HMAC_SECRET_EXTRA %j', (HMAC_SECRET_EXTRA, list) => {
    const result = parseEnv({ ...valid, HMAC_SECRET_EXTRA })
    expect(result.success && result.data.HMAC_SECRET_EXTRA).toEqual(list)
  })

  it.each([
    ['a'.repeat(31)], // Too short
    [`${'a'.repeat(32)},short`],
    [`${'a'.repeat(32)},`],
    [`,${'a'.repeat(32)}`],
    [`${'a'.repeat(32)},,${'b'.repeat(32)}`],
    [`${'a'.repeat(32)}, ${'b'.repeat(32)}`], // A space
    [`${'a'.repeat(32)}\n`],
    [HMAC_SECRET], // The same secret again
    [`${'a'.repeat(32)},${'a'.repeat(32)}`],
  ])('refuses the HMAC_SECRET_EXTRA %j without showing it', (HMAC_SECRET_EXTRA) => {
    const error = errorFor({ ...valid, HMAC_SECRET_EXTRA })
    expect(error).toContain('HMAC_SECRET_EXTRA must')
    expect(error).not.toMatch(/aaa|bbb|xxx|short/)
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

describe('PRACTICE_EXAMS_PER_DAY', () => {
  it.each([[undefined, 50], ['', 50], ['1', 1], ['1000', 1000]])('accepts %j as %d', (value, expected) => {
    expect(parseEnv({ ...valid, PRACTICE_EXAMS_PER_DAY: value })).toMatchObject({ data: { PRACTICE_EXAMS_PER_DAY: expected } })
  })

  it.each(['0', '1001', '-1', '5.5', '1e2', ' 5', 'many'])('refuses %j', (value) => {
    expect(errorFor({ ...valid, PRACTICE_EXAMS_PER_DAY: value })).toContain('PRACTICE_EXAMS_PER_DAY must be a whole number from 1 to 1000')
  })
})

// 1.15: a small number would lock out an exam
describe.each([
  ['LIMIT_SESSION_PER_MINUTE', 300, 600],
  ['LIMIT_VISITORS_PER_MINUTE', 1500, 3000],
])('%s', (name, least, normal) => {
  it('has a normal value, and accepts the smallest and the largest one', () => {
    const cases = [[undefined, normal], ['', normal], [String(least), least], ['9999999', 9999999]]
    for (const [value, expected] of cases) {
      expect(parseEnv({ ...valid, [name]: value })).toMatchObject({ success: true, data: { [name]: expected } })
    }
  })

  it.each([String(least - 1), '0', '-600', '600.5', '1e4', ' 6000', '6000 ', '10000000', 'many'])('refuses %j', (value) => {
    const error = errorFor({ ...valid, [name]: value })
    expect(error).toContain(`${name} must be a whole number from ${least} to 9999999`)
    expect(error.match(new RegExp(name, 'g'))).toHaveLength(1)
  })
})

describe('the storage settings', () => {
  const s3 = {
    ...valid,
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: 'https://storage.example/s3',
    S3_REGION: 'eu-central-1',
    S3_BUCKET: 'academy-books',
    S3_ACCESS_KEY_ID: 'the-key-id',
    S3_SECRET_ACCESS_KEY: 'the-secret-key',
  }
  const production = { ...valid, NODE_ENV: 'production' }

  it.each([undefined, ''])('are a local folder when nothing is set in development (%j)', (value) => {
    const names = Object.keys(s3).filter((name) => /^S(3|TORAGE)_/.test(name))
    const result = parseEnv({ ...valid, STORAGE_LOCAL_DIR: value, ...Object.fromEntries(names.map((name) => [name, value])) })
    expect(result).toMatchObject({ success: true, data: { STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: '.storage' } })
  })

  it('accept S3 in development and in production', () => {
    expect(parseEnv(s3)).toMatchObject({ success: true, data: { STORAGE_DRIVER: 's3', S3_BUCKET: 'academy-books' } })
    expect(parseEnv({ ...s3, NODE_ENV: 'production' }).success).toBe(true)
  })

  it('need a driver in production, and a folder for the local one', () => {
    const local = { ...production, STORAGE_DRIVER: 'local' }
    expect(errorFor(production)).toContain('STORAGE_DRIVER is missing')
    expect(errorFor(local)).toContain('STORAGE_LOCAL_DIR is missing')
    expect(errorFor({ ...local, STORAGE_LOCAL_DIR: '' })).toContain('STORAGE_LOCAL_DIR is missing')
    // Inside the folder of the app, which is replaced at each deployment
    expect(errorFor({ ...local, STORAGE_LOCAL_DIR: 'my-books' })).toContain('STORAGE_LOCAL_DIR must be a full path')
    expect(parseEnv({ ...local, STORAGE_LOCAL_DIR: '/var/books' }).success).toBe(true)
  })

  it.each(['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])(
    'need %s for S3',
    (name) => {
      for (const value of [undefined, '']) expect(errorFor({ ...s3, [name]: value })).toContain(`${name} is missing`)
    }
  )

  it.each([
    ['STORAGE_DRIVER', 'ftp-value'],
    ['STORAGE_LOCAL_DIR', 'public/secret-place'],
    ['STORAGE_LOCAL_DIR', './x/../Public'],
    ['STORAGE_LOCAL_DIR', `${process.cwd()}/public`],
    ['STORAGE_LOCAL_DIR', '.next/static/books'],
    // The same app through a link, as many servers have it for the newest version
    ['STORAGE_LOCAL_DIR', '/srv/academy/current/public/books'],
    ['S3_ENDPOINT', 'storage-without-protocol'],
    ['S3_ENDPOINT', 'http://storage.example'],
    ['S3_ENDPOINT', 'http://localhost.evil.example'],
    ['S3_ENDPOINT', 'https://user:the-password@storage.example'],
    ['S3_ENDPOINT', 'https://storage.example/?key=the-password'],
    ['S3_REGION', 'eu central/1'],
    ['S3_BUCKET', 'books/../other'],
    ['S3_BUCKET', 'Books'],
    // Copied with a space or a line end, they would fail only at the first upload
    ['S3_ACCESS_KEY_ID', 'the-key-id\n'],
    ['S3_ACCESS_KEY_ID', 'مفتاح'],
    ['S3_SECRET_ACCESS_KEY', ' the-secret-key'],
  ])('refuse %s=%s, without showing the value', (name, value) => {
    const error = errorFor({ ...s3, [name]: value })
    expect(error).toContain(`${name} must`)
    expect(error).not.toContain(value)
    expect(error).not.toContain('the-')
  })

  it.each(['http://localhost:9000', 'http://127.0.0.1:9000/', 'https://storage.example'])('accept the address %s', (value) => {
    const result = parseEnv({ ...s3, S3_ENDPOINT: value })
    expect(result.success && result.data.S3_ENDPOINT).toBe(value.replace(/\/$/, ''))
  })

  it('are named together with the other bad variables', () => {
    const error = errorFor({ NODE_ENV: 'production', STORAGE_DRIVER: 's3', S3_BUCKET: 'B' })
    for (const name of ['DATABASE_URL', 'HMAC_SECRET', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_SECRET_ACCESS_KEY']) {
      expect(error).toContain(name)
    }
  })
})

describe('the built server', () => {
  const s3 = {
    STORAGE_DRIVER: 's3',
    // Nothing listens on port 1
    S3_ENDPOINT: 'http://127.0.0.1:1',
    S3_REGION: 'local',
    S3_BUCKET: 'books',
    S3_ACCESS_KEY_ID: 'the-key-id',
    S3_SECRET_ACCESS_KEY: 'the-secret-key',
  }

  it.each([
    ['HMAC_SECRET is missing', { HMAC_SECRET: '' }],
    ['S3_BUCKET is missing', { ...s3, S3_BUCKET: '' }],
    ['STORAGE_DRIVER is missing', { STORAGE_DRIVER: '' }],
  ])('exits with code 1: %s', async (problem, bad) => {
    const { code, output } = await runUntilExit({ DATABASE_URL, HMAC_SECRET, ...bad })
    expect(code).toBe(1)
    expect(output).toContain(problem)
    for (const secret of ['db-password', 'the-key-id', 'the-secret-key']) expect(output).not.toContain(secret)
  }, 30_000)

  it('starts while the storage does not answer (12.8)', async () => {
    const server = await startBuiltServer({ DATABASE_URL, HMAC_SECRET, ...s3 })
    try {
      expect((await fetch(`${server.url}/login`)).status).toBe(200)
    } finally {
      await server.stop()
    }
  }, 30_000)

  async function runUntilExit(env: Record<string, string>) {
    const root = fileURLToPath(new URL('../../..', import.meta.url))
    expect(existsSync(`${root}/.next/BUILD_ID`), 'run `npm run build` first').toBe(true)

    const server = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', '--port', '0'],
      // Set but empty, so Next.js does not fill it in from a local .env file
      { cwd: root, env: { ...process.env, NODE_ENV: 'production', ...env } }
    )
    let output = ''
    server.stdout.on('data', (chunk) => (output += chunk))
    server.stderr.on('data', (chunk) => (output += chunk))

    const stopIfStillRunning = setTimeout(() => server.kill('SIGKILL'), 20_000)
    const code = await new Promise((resolve) => server.on('close', resolve))
    clearTimeout(stopIfStillRunning)
    return { code, output }
  }
})

describe('parseStorageEnv', () => {
  it('reads a storage without the other settings of the site, with the same rules', () => {
    const s3 = { STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://s3.example.com/', S3_REGION: 'x', S3_BUCKET: 'books', S3_ACCESS_KEY_ID: 'a', S3_SECRET_ACCESS_KEY: 'b' }
    expect(parseStorageEnv(s3)).toMatchObject({ success: true, data: { STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://s3.example.com' } })
    expect(parseStorageEnv({ ...s3, S3_BUCKET: '', S3_REGION: 'secret value!' })).toEqual({
      success: false, problems: ['S3_REGION must have only letters, digits and -', 'S3_BUCKET is missing'],
    })
    expect(parseStorageEnv({ NODE_ENV: 'production' })).toEqual({ success: false, problems: ['STORAGE_DRIVER is missing. It must be local or s3'] })
  })
})
