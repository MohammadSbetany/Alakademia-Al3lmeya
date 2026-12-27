import { createHash, createHmac, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { S3Config } from '@/lib/storage/s3'

// A small S3 server in memory, only for tests. It knows the 8 calls of the driver and is as strict as S3.

type Problem = {
  /** Only for requests with this method and, if set, this text in the address */
  method: string
  match?: string
  /** How many requests. Without it, all */
  times?: number
} & (
  | { kind: 'fail'; status: number; code?: string }
  | { kind: 'slow'; ms: number }
  // The work is done, but the answer never arrives
  | { kind: 'lose' }
  // The connection ends after some bytes of the file
  | { kind: 'cut'; bytes: number }
  | { kind: 'answer'; status: number; headers?: Record<string, string>; body?: string }
)
type Upload = { key: string; parts: Map<number, { etag: string; bytes: Buffer }> }

const REGION = 'test-region'
const BUCKET = 'academy-books'
const ACCESS_KEY = 'TESTACCESSKEY'
export const SECRET_KEY = 'test/secret+key'
const MIN_PART = 5 * 1024 * 1024

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest()
const encode = (text: string) =>
  encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

class Refused extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code)
  }
}

/** Signature Version 4, written from the documentation of AWS and not with the package of the driver */
function checkSignature(request: IncomingMessage, url: URL, body: Buffer): void {
  const { headers } = request
  const match = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([\w;-]+), Signature=([0-9a-f]{64})$/
    .exec(headers.authorization ?? '')
  if (!match) throw new Refused(403, 'AccessDenied')
  const [, accessKey, day, region, signed, signature] = match
  if (accessKey !== ACCESS_KEY) throw new Refused(403, 'InvalidAccessKeyId')
  const date = String(headers['x-amz-date'])
  const time = Date.parse(date.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'))
  if (!(Math.abs(Date.now() - time) < 15 * 60_000) || !date.startsWith(day)) throw new Refused(403, 'RequestTimeTooSkewed')
  const names = signed.split(';')
  for (const name of ['host', 'x-amz-content-sha256', 'x-amz-date']) {
    if (!names.includes(name)) throw new Refused(403, 'AccessDenied')
  }

  const hash = String(headers['x-amz-content-sha256'])
  if (hash !== 'UNSIGNED-PAYLOAD' && hash !== sha256(body)) throw new Refused(400, 'XAmzContentSHA256Mismatch')
  const query = [...url.searchParams].map(([name, value]) => `${encode(name)}=${encode(value)}`).sort().join('&')
  const canonical = [
    request.method, url.pathname, query, ...names.map((name) => `${name}:${headers[name]}`), '', signed, hash,
  ].join('\n')
  const scope = `${day}/${region}/s3/aws4_request`
  const key = [region, 's3', 'aws4_request'].reduce<Buffer>(hmac, hmac(`AWS4${SECRET_KEY}`, day))
  const expected = hmac(key, `AWS4-HMAC-SHA256\n${date}\n${scope}\n${sha256(canonical)}`).toString('hex')
  if (region !== REGION || signature !== expected) throw new Refused(403, 'SignatureDoesNotMatch')
}

/** For startBuiltServer(), so that the site uses this server */
export const s3Variables = ({ endpoint, region, bucket, accessKeyId, secretAccessKey }: S3Config) => ({
  STORAGE_DRIVER: 's3', S3_ENDPOINT: endpoint, S3_REGION: region, S3_BUCKET: bucket,
  S3_ACCESS_KEY_ID: accessKeyId, S3_SECRET_ACCESS_KEY: secretAccessKey,
})

/** The configuration of a server on this port */
export const s3Config = (port: number): S3Config => ({
  endpoint: `http://127.0.0.1:${port}`, region: REGION, bucket: BUCKET, accessKeyId: ACCESS_KEY, secretAccessKey: SECRET_KEY,
})

export async function startS3Server(onPort = 0) {
  const files = new Map<string, Buffer>()
  const uploads = new Map<string, Upload>()
  let problems: Problem[] = []
  const requests: string[] = []

  const uploadOf = (id: string, key: string) => {
    const upload = uploads.get(id)
    if (upload?.key !== key) throw new Refused(404, 'NoSuchUpload')
    return upload
  }

  function work(request: IncomingMessage, url: URL, body: Buffer, response: ServerResponse) {
    const [, bucket, ...rest] = url.pathname.split('/')
    if (bucket !== BUCKET) throw new Refused(404, 'NoSuchBucket')
    const key = rest.join('/')
    const id = url.searchParams.get('uploadId')
    const answer = (status: number, headers: Record<string, string | number> = {}, data: string | Buffer = '') =>
      () => response.writeHead(status, headers).end(data)

    if (request.method === 'POST' && url.searchParams.has('uploads')) {
      const uploadId = `${randomUUID()}+/=`
      uploads.set(uploadId, { key, parts: new Map() })
      return answer(200, {}, `<InitiateMultipartUploadResult><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`)
    }
    if (request.method === 'PUT' && id !== null) {
      const etag = `"${createHash('md5').update(body).digest('hex')}"`
      uploadOf(id, key).parts.set(Number(url.searchParams.get('partNumber')), { etag, bytes: body })
      return answer(200, { etag })
    }
    if (request.method === 'POST' && id !== null) {
      const { parts } = uploadOf(id, key)
      const list = [...body.toString().matchAll(/<Part><PartNumber>(\d+)<\/PartNumber><ETag>([^<]+)<\/ETag><\/Part>/g)]
      if (list.length === 0) throw new Refused(400, 'MalformedXML')
      const joined = list.map(([, number, etag], i) => {
        const part = parts.get(Number(number))
        if (part?.etag !== etag) throw new Refused(400, 'InvalidPart')
        if (i < list.length - 1 && part.bytes.length < MIN_PART) throw new Refused(400, 'EntityTooSmall')
        return part.bytes
      })
      files.set(key, Buffer.concat(joined))
      uploads.delete(id)
      return answer(200, {}, '<CompleteMultipartUploadResult></CompleteMultipartUploadResult>')
    }
    if (request.method === 'DELETE' && id !== null) {
      uploadOf(id, key)
      uploads.delete(id)
      return answer(204)
    }
    if (request.method === 'PUT') {
      files.set(key, body)
      return answer(200)
    }
    if (request.method === 'DELETE') {
      files.delete(key)
      return answer(204)
    }
    const file = files.get(key)
    if (!file) throw new Refused(404, 'NoSuchKey')
    if (request.method === 'HEAD') return answer(200, { 'content-length': file.length })
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '')
    if (!range) return answer(200, { 'content-length': file.length }, file)
    const [start, end] = [Number(range[1]), Math.min(Number(range[2]), file.length - 1)]
    if (start >= file.length) throw new Refused(416, 'InvalidRange')
    const headers = { 'content-range': `bytes ${start}-${end}/${file.length}`, 'content-length': end - start + 1 }
    return answer(206, headers, file.subarray(start, end + 1))
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://127.0.0.1')
    requests.push(`${request.method} ${request.url}`)
    try {
      if (['PUT', 'POST'].includes(request.method!) && request.headers['content-length'] === undefined) {
        throw new Refused(411, 'MissingContentLength')
      }
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk)
      const body = Buffer.concat(chunks)
      checkSignature(request, url, body)

      const problem = problems.find((p) => p.method === request.method && p.times !== 0 && request.url!.includes(p.match ?? ''))
      if (problem?.times) problem.times -= 1
      if (problem?.kind === 'fail') throw new Refused(problem.status, problem.code ?? 'InternalError')
      if (problem?.kind === 'answer') return void response.writeHead(problem.status, problem.headers).end(problem.body)
      if (problem?.kind === 'slow') await new Promise((resolve) => setTimeout(resolve, problem.ms))
      const answer = work(request, url, body, response)
      if (problem?.kind === 'lose') return void request.socket.destroy()
      if (problem?.kind === 'cut') {
        const { bytes } = problem
        Object.assign(response, { end: (data: Buffer) => response.write(data.subarray(0, bytes), () => request.socket.destroy()) })
      }
      answer()
    } catch (error) {
      if (!(error instanceof Refused)) return void response.destroy()
      // Like S3: the text of an error has the key and the bucket
      response.writeHead(error.status, { 'content-type': 'application/xml' })
      response.end(`<Error><Code>${error.code}</Code><Resource>${url.pathname}</Resource></Error>`)
    }
  })
  await new Promise<void>((resolve) => server.listen(onPort, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  const config = s3Config(port)
  return {
    config,
    files,
    uploads,
    /** Every request since the last reset, for example 'GET /academy-books/x' */
    requests,
    cause: (problem: Problem) => void problems.push({ ...problem }),
    reset() {
      problems = []
      requests.length = 0
    },
    stop() {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}
