import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { runScript } from '../setup/run-script'
import { s3Variables, startS3Server } from '../storage/s3-server'

const check = (env: Record<string, string>) => runScript('check:storage', { env })

let folder: string
let server: Awaited<ReturnType<typeof startS3Server>>

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'check-storage-'))
  server = await startS3Server()
})
afterEach(() => server.reset())
afterAll(async () => {
  await server?.stop()
  await rm(folder, { recursive: true, force: true })
})

describe('the storage check command', () => {
  it('works with the local driver and leaves no file', async () => {
    const root = join(folder, randomUUID())
    expect(await check({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: root })).toEqual({
      status: 0,
      stdout: 'The storage works (local): a test file was written, read and removed.\n',
      stderr: '',
    })
    expect(await readdir(root)).toEqual([])
  })

  it('works with the S3 driver and leaves no file', async () => {
    expect(await check(s3Variables(server.config))).toEqual({
      status: 0,
      stdout: 'The storage works (s3): a test file was written, read and removed.\n',
      stderr: '',
    })
    expect(server.files.size).toBe(0)
  })

  it('names the code of a local folder that cannot be used, not the folder', async () => {
    const file = join(folder, 'not-a-folder')
    await writeFile(file, '')
    const result = await check({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: file })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toMatch(/^The storage check failed while writing the test file: [A-Z_]+\n$/)
  })

  it('names the code of a refused or missing S3 storage, never a key or an address', async () => {
    const stopped = await startS3Server()
    await stopped.stop()
    const variables = s3Variables(server.config)
    for (const env of [{ ...variables, S3_BUCKET: 'another-bucket' }, s3Variables(stopped.config)]) {
      const result = await check(env)
      expect(result).toMatchObject({ status: 1, stdout: '' })
      // The whole output is one line with only the code, so it holds no key and no address
      expect(result.stderr).toMatch(/^The storage check failed while writing the test file: [A-Za-z0-9_]+\n$/)
    }
  })

  it('names a variable that is missing, without the values of the others', async () => {
    const result = await check({ ...s3Variables(server.config), S3_SECRET_ACCESS_KEY: '' })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('S3_SECRET_ACCESS_KEY is missing')
    expect(result.stderr).not.toContain(server.config.accessKeyId)
    expect(result.stderr).not.toContain(server.config.endpoint)
  })
})
