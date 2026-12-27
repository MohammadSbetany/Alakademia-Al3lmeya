import { AwsV4Signer } from 'aws4fetch'
import { StorageError, type BookStorage } from './types'

export type S3Config = { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string }

const ANSWER_MS = 30_000

export function createS3Storage(config: S3Config): BookStorage {
  const { endpoint, bucket, region, accessKeyId, secretAccessKey } = config
  type Body = Uint8Array<ArrayBuffer> | string
  async function call(method: string, key: string, query = '', init: { headers?: Record<string, string>; body?: Body } = {}, okStatus: number[] = []) {
    for (let attempt = 1; ; attempt++) {
      const signer = new AwsV4Signer({ method, url: `${endpoint}/${bucket}/${key}${query}`, headers: init.headers, body: init.body, accessKeyId, secretAccessKey, region, service: 's3' })
      const { url, headers } = await signer.sign()
      const patience = new AbortController()
      const timer = setTimeout(() => patience.abort(), ANSWER_MS) // Until the answer starts. A long download may take longer
      // Address and bytes, not a Request: the fetch of Next.js sends a Request without its length, and S3 refuses that
      const res = await fetch(url, { method, headers, body: init.body, cache: 'no-store', signal: patience.signal }).finally(() => clearTimeout(timer))
      if (res.ok || okStatus.includes(res.status)) return res
      const code = /<Code>(\w+)<\/Code>/.exec(await res.text())?.[1] ?? ''
      if (res.status < 500 || attempt === 3) throw new StorageError(`${method}_${res.status}_${code}`)
      await new Promise((resolve) => setTimeout(resolve, 200 * attempt)) // "Slow down" and short failures are normal for S3
    }
  }
  const size = async (key: string) => {
    const res = await call('HEAD', key, '', {}, [404])
    return res.status === 404 ? null : Number(res.headers.get('content-length'))
  }
  return {
    async startUpload(key) {
      const xml = await (await call('POST', key, '?uploads', { headers: { 'content-type': 'application/pdf' } })).text()
      const id = /<UploadId>([^<]+)<\/UploadId>/.exec(xml)?.[1]
      if (!id) throw new StorageError('NO_UPLOAD_ID')
      return id
    },
    async putPart(key, id, part, bytes) {
      const res = await call('PUT', key, `?partNumber=${part}&uploadId=${encodeURIComponent(id)}`, { body: bytes })
      const etag = res.headers.get('etag')
      if (!etag) throw new StorageError('NO_ETAG')
      return etag
    },
    async finishUpload(key, id, parts) {
      const body = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.part}</PartNumber><ETag>${p.etag}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
      const xml = await (await call('POST', key, `?uploadId=${encodeURIComponent(id)}`, { body })).text()
      // S3 can answer 200 and still put an error in the body
      if (!xml.includes('<CompleteMultipartUploadResult')) throw new StorageError('FINISH_FAILED')
    },
    async abortUpload(key, id) { await call('DELETE', key, `?uploadId=${encodeURIComponent(id)}`, {}, [404]) },
    async put(key, bytes) { await call('PUT', key, '', { body: bytes, headers: { 'content-type': 'application/pdf' } }) },
    size,
    async open(key, range) {
      const res = await call('GET', key, '', range ? { headers: { range: `bytes=${range.start}-${range.end}` } } : {})
      if (range && res.status !== 206) throw new StorageError('RANGE_IGNORED')
      const total = range ? Number(res.headers.get('content-range')?.split('/')[1]) : Number(res.headers.get('content-length'))
      if (!res.body) throw new StorageError('NO_BODY')
      return { body: res.body, size: total }
    },
    async remove(key) { await call('DELETE', key, '', {}, [404]) },
  }
}
