import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { StorageError, type BookStorage } from '@/lib/storage'
import { createS3Storage } from '@/lib/storage/s3'
import { BAD_KEYS, driverTests } from './driver-tests'
import { SECRET_KEY, startS3Server } from './s3-server'

let server: Awaited<ReturnType<typeof startS3Server>>
let storage: BookStorage
const bytes = new Uint8Array([1, 2, 3])
const newKey = () => `books/${randomUUID()}/original.pdf`
/** An address of the same computer where nothing listens any more */
let nobody: string

const visited = new Set<string>()
const realFetch = globalThis.fetch

beforeAll(async () => {
  server = await startS3Server()
  storage = createS3Storage(server.config)
  const stopped = await startS3Server()
  nobody = stopped.config.endpoint
  await stopped.stop()
})
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    visited.add(new URL(String(input)).origin)
    return realFetch(input, init)
  })
})
afterEach(() => {
  server.reset()
  vi.unstubAllEnvs()
})
afterAll(async () => {
  await server?.stop()
  // 12.1: no internet
  expect([...visited].sort()).toEqual([nobody, server.config.endpoint].sort())
})

const codeOf = async (run: Promise<unknown>) => {
  const error = await run.then(() => null, (reason: unknown) => reason)
  expect(error).toBeInstanceOf(StorageError)
  return (error as StorageError).code
}

driverTests(() => storage)

describe('the S3 driver', () => {
  it('is used when the configuration says so', async () => {
    vi.resetModules()
    vi.stubEnv('STORAGE_DRIVER', 's3')
    vi.stubEnv('S3_ENDPOINT', `${server.config.endpoint}/`)
    vi.stubEnv('S3_REGION', server.config.region)
    vi.stubEnv('S3_BUCKET', server.config.bucket)
    vi.stubEnv('S3_ACCESS_KEY_ID', server.config.accessKeyId)
    vi.stubEnv('S3_SECRET_ACCESS_KEY', server.config.secretAccessKey)
    const { bookStorage } = await import('@/lib/storage')
    const key = newKey()
    await bookStorage().put(key, bytes)
    expect(server.files.get(key)).toEqual(Buffer.from(bytes))
  })

  it('works with an endpoint that has a path', async () => {
    // The server takes the first part of the path as the bucket
    const inPath = createS3Storage({ ...server.config, endpoint: `${server.config.endpoint}/academy-books`, bucket: 'inside' })
    const key = newKey()
    await inPath.put(key, bytes)
    expect(server.files.has(`inside/${key}`)).toBe(true)
  })

  it.each(BAD_KEYS)('sends nothing for the key %j', async (key) => {
    expect(await codeOf(storage.remove(key))).toBe('BAD_KEY')
    expect(await codeOf(storage.abortUpload(key, 'x'))).toBe('BAD_KEY')
    expect(server.requests).toEqual([])
  })

  // `DELETE key?uploadId=` could remove the finished file
  it('sends nothing without an upload ID', async () => {
    const key = newKey()
    await storage.put(key, bytes)
    server.reset()
    expect(await codeOf(storage.abortUpload(key, ''))).toBe('BAD_UPLOAD_ID')
    expect(await codeOf(storage.putPart(key, '', 1, bytes))).toBe('BAD_UPLOAD_ID')
    expect(await codeOf(storage.finishUpload(key, '', [{ part: 1, etag: 'x' }]))).toBe('BAD_UPLOAD_ID')
    expect(server.requests).toEqual([])
    expect(server.files.has(key)).toBe(true)
  })
})

describe('the keys of the site', () => {
  it('are needed: a request without a signature is refused', async () => {
    const key = newKey()
    await storage.put(key, bytes)
    const address = `${server.config.endpoint}/${server.config.bucket}/${key}`
    for (const method of ['GET', 'HEAD', 'DELETE', 'PUT']) {
      const answer = await realFetch(address, { method, body: method === 'PUT' ? 'x' : undefined })
      expect(answer.status).toBe(403)
    }
    expect(server.files.get(key)).toEqual(Buffer.from(bytes))
  })

  it('must be the right ones', async () => {
    const key = newKey()
    await storage.put(key, bytes)
    const wrong = { secretAccessKey: 'wrong', accessKeyId: 'WRONG', region: 'elsewhere' }
    for (const [name, value] of Object.entries(wrong)) {
      const other = createS3Storage({ ...server.config, [name]: value })
      expect(await codeOf(other.open(key))).toMatch(/^GET_403_(SignatureDoesNotMatch|InvalidAccessKeyId)$/)
      expect(await codeOf(other.put(key, new Uint8Array(1)))).toMatch(/^PUT_403_/)
    }
    expect(server.files.get(key)).toEqual(Buffer.from(bytes))
  })

  it('sign one request: it cannot be used for another file', async () => {
    const [mine, other] = [newKey(), newKey()]
    await storage.put(other, bytes)
    vi.mocked(fetch).mockClear()
    await storage.size(mine)
    const [address, init] = vi.mocked(fetch).mock.calls[0]
    const stolen = String(address).replace(mine, other)
    expect((await realFetch(stolen, { method: 'HEAD', headers: init!.headers })).status).toBe(403)
  })

  it('never are in an address', async () => {
    await storage.put(newKey(), bytes)
    expect(server.requests.join()).not.toMatch(/X-Amz|Signature|TESTACCESSKEY/i)
  })
})

describe('failures', () => {
  it('of S3 are tried three times', async () => {
    const key = newKey()
    server.cause({ method: 'PUT', kind: 'fail', status: 503, code: 'SlowDown', times: 2 })
    await storage.put(key, bytes)
    expect(server.requests).toHaveLength(3)
    server.reset()
    server.cause({ method: 'GET', kind: 'fail', status: 500 })
    expect(await codeOf(storage.open(key))).toBe('GET_500_InternalError')
    expect(server.requests).toHaveLength(3)
  })

  it('that will stay are not tried again', async () => {
    server.cause({ method: 'GET', kind: 'fail', status: 403, code: 'AccessDenied' })
    expect(await codeOf(storage.open(newKey()))).toBe('GET_403_AccessDenied')
    expect(server.requests).toHaveLength(1)
  })

  it('of the connection are tried again, but not after a POST', async () => {
    const key = newKey()
    server.cause({ method: 'PUT', kind: 'lose', times: 1 })
    await storage.put(key, bytes)
    expect(server.requests).toHaveLength(2)
    server.reset()
    server.cause({ method: 'POST', kind: 'lose' })
    expect(await codeOf(storage.startUpload(key))).toMatch(/^POST_/)
    expect(server.requests).toHaveLength(1)
  })

  it('a lost answer of the join: the size shows that the file is complete', async () => {
    const key = newKey()
    const id = await storage.startUpload(key)
    const etag = await storage.putPart(key, id, 1, bytes)
    server.cause({ method: 'POST', kind: 'lose' })
    expect(await codeOf(storage.finishUpload(key, id, [{ part: 1, etag }]))).toMatch(/^POST_/)
    expect(await storage.size(key)).toBe(bytes.length)
  })

  it('an answer 200 with an error in the text: the file is not joined', async () => {
    const key = newKey()
    const id = await storage.startUpload(key)
    const etag = await storage.putPart(key, id, 1, bytes)
    server.cause({ method: 'POST', kind: 'answer', status: 200, body: '<Error><Code>InternalError</Code></Error>', times: 1 })
    expect(await codeOf(storage.finishUpload(key, id, [{ part: 1, etag }]))).toBe('FINISH_FAILED')
    expect(await storage.size(key)).toBeNull()
    await storage.finishUpload(key, id, [{ part: 1, etag }])
    expect(await storage.size(key)).toBe(bytes.length)
  })

  it('a storage that does not answer in time', async () => {
    server.cause({ method: 'GET', kind: 'slow', ms: 2000 })
    const impatient = createS3Storage(server.config, 50)
    expect(await codeOf(impatient.open(newKey()))).toBe('GET_TIMEOUT')
    expect(server.requests).toHaveLength(1)
  })

  it('a storage that ignores the range: never the wrong part of a file', async () => {
    const key = newKey()
    server.cause({ method: 'GET', kind: 'answer', status: 200, body: 'the whole file' })
    expect(await codeOf(storage.open(key, { start: 1, end: 2 }))).toBe('RANGE_IGNORED')
  })

  it('a redirect is not followed', async () => {
    server.cause({ method: 'GET', kind: 'answer', status: 307, headers: { location: 'https://evil.example/' } })
    expect(await codeOf(storage.open(newKey()))).toBe('GET_307_UNKNOWN')
  })

  it('have no address, key or secret in the error', async () => {
    const key = newKey()
    const unreachable = createS3Storage({ ...server.config, endpoint: nobody })
    const runs = [
      storage.open(key),
      createS3Storage({ ...server.config, secretAccessKey: 'wrong' }).open(key),
      unreachable.open(key),
      unreachable.startUpload(key),
    ]
    const codes: string[] = []
    for (const result of await Promise.allSettled(runs)) {
      const { reason } = result as PromiseRejectedResult
      codes.push(reason.code)
      expect(reason.message).toBe(reason.code)
      expect(reason.cause).toBeUndefined()
      const shown = `${reason.stack} ${JSON.stringify(reason)} ${Object.values(reason)}`
      for (const secret of [key, key.split('/')[1], '127.0.0.1', server.config.bucket, server.config.accessKeyId, SECRET_KEY]) {
        expect(shown).not.toContain(secret)
      }
    }
    expect(codes).toEqual([
      'GET_404_NoSuchKey', 'GET_403_SignatureDoesNotMatch', 'GET_ECONNREFUSED', 'POST_ECONNREFUSED',
    ])
  })
})
