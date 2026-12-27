import { createHash } from 'node:crypto'
import { AwsV4Signer } from 'aws4fetch'
import { checkKey, checkPart, checkParts, checkRange, StorageError, type BookStorage } from './types'

export type S3Config = {
  /** Without a slash at the end */
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

const TRIES = 3
const ANSWER_MS = 30_000
// S3 can start its answer and then need time to join the parts
const TEXT_MS = 120_000

type Body = Uint8Array<ArrayBuffer> | string
type Options = { headers?: Record<string, string>; body?: Body; okStatus?: number[] }

/** Errors of fetch can have the address and the port in them */
const networkError = (method: string, error: unknown) => {
  const { name, cause } = error as { name?: string; cause?: { code?: string } }
  return new StorageError(`${method}_${name === 'AbortError' ? 'TIMEOUT' : (cause?.code ?? 'NETWORK')}`)
}

/** Any storage with the protocol of S3, in a private bucket. `answerMs`: how long to wait until an answer starts */
export function createS3Storage(config: S3Config, answerMs = ANSWER_MS): BookStorage {
  const { endpoint, bucket, region, accessKeyId, secretAccessKey } = config

  async function send(method: string, address: string, { headers: given, body }: Options) {
    // With the hash, S3 refuses bytes that changed on the way
    const hash = body === undefined ? undefined : { 'x-amz-content-sha256': createHash('sha256').update(body).digest('hex') }
    const signer = new AwsV4Signer({
      method, url: address, headers: { ...given, ...hash }, body, accessKeyId, secretAccessKey, region, service: 's3',
    })
    const { url, headers } = await signer.sign()
    // Compressed answers have no length. After signing, because some proxies change this header
    headers.set('accept-encoding', 'identity')

    const patience = new AbortController()
    let timer = setTimeout(() => patience.abort(), answerMs)
    try {
      // Address and bytes, not a Request: the fetch of Next.js sends a Request without its length, and S3 refuses that.
      // A redirect would send the request to an address that nobody configured
      const response = await fetch(url, { method, headers, body, cache: 'no-store', redirect: 'manual', signal: patience.signal })
      // A download may take as long as it needs
      if (method === 'GET' && response.ok) return { response, text: '' }
      clearTimeout(timer)
      timer = setTimeout(() => patience.abort(), TEXT_MS)
      return { response, text: await response.text() }
    } catch (error) {
      throw networkError(method, error)
    } finally {
      clearTimeout(timer)
    }
  }

  async function call(method: string, key: string, query = '', options: Options = {}) {
    const address = `${endpoint}/${bucket}/${checkKey(key)}${query}`
    for (let attempt = 1; ; attempt++) {
      const last = attempt === TRIES
      try {
        const { response, text } = await send(method, address, options)
        if (response.ok || options.okStatus?.includes(response.status)) return { response, text }
        const code = /<Code>(\w{1,60})<\/Code>/.exec(text)?.[1] ?? 'UNKNOWN'
        const error = new StorageError(`${method}_${response.status}_${code}`)
        if (response.status < 500 || last) throw error
      } catch (error) {
        // A lost connection. After a POST nobody knows whether it worked, and a second one could not tell
        const again = (error as StorageError).code.match(/^(GET|HEAD|PUT|DELETE)_(?!TIMEOUT|\d)/)
        if (!again || last) throw error
      }
      // Short failures and "slow down" are normal for S3
      await new Promise((resolve) => setTimeout(resolve, 200 * attempt))
    }
  }

  const inUpload = (uploadId: string) => {
    // Without an ID, S3 would take the request as one for the finished file, and DELETE would remove it
    if (!uploadId) throw new StorageError('BAD_UPLOAD_ID')
    return `uploadId=${encodeURIComponent(uploadId)}`
  }
  const lengthIn = (value: string | null | undefined) => {
    if (!/^\d+$/.test(value ?? '')) throw new StorageError('NO_LENGTH')
    return Number(value)
  }
  // Backups are encrypted files, and lists of numbers
  const typeOf = (key: string) => ({ 'content-type': key.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream' })

  return {
    async startUpload(key) {
      const { text } = await call('POST', key, '?uploads', { headers: typeOf(key) })
      const id = /<UploadId>([^<]+)<\/UploadId>/.exec(text)?.[1]
      if (!id) throw new StorageError('NO_UPLOAD_ID')
      return id
    },

    async putPart(key, uploadId, part, bytes) {
      checkKey(key)
      checkPart(part, bytes)
      const { response } = await call('PUT', key, `?partNumber=${part}&${inUpload(uploadId)}`, { body: bytes })
      const etag = response.headers.get('etag')
      if (!etag) throw new StorageError('NO_ETAG')
      return etag
    },

    async finishUpload(key, uploadId, parts) {
      checkKey(key)
      const list = checkParts(parts).map(({ part, etag }) => {
        const text = etag.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        return `<Part><PartNumber>${part}</PartNumber><ETag>${text}</ETag></Part>`
      })
      const body = `<CompleteMultipartUpload>${list.join('')}</CompleteMultipartUpload>`
      const { text } = await call('POST', key, `?${inUpload(uploadId)}`, { body })
      // S3 can answer 200 and still have an error in the text
      if (!text.includes('<CompleteMultipartUploadResult')) throw new StorageError('FINISH_FAILED')
    },

    async abortUpload(key, uploadId) {
      await call('DELETE', checkKey(key), `?${inUpload(uploadId)}`, { okStatus: [404] })
    },

    async put(key, bytes) {
      await call('PUT', key, '', { body: bytes, headers: typeOf(key) })
    },

    async open(key, range) {
      checkKey(key)
      if (range) checkRange(range)
      const headers = range && { range: `bytes=${range.start}-${range.end}` }
      const { response } = await call('GET', key, '', { headers })
      try {
        if (!response.body) throw new StorageError('NO_BODY')
        if (range && response.status !== 206) throw new StorageError('RANGE_IGNORED')
        const { headers: answer } = response
        const size = lengthIn(range ? answer.get('content-range')?.split('/')[1] : answer.get('content-length'))
        return { body: response.body, size }
      } catch (error) {
        await response.body?.cancel()
        throw error
      }
    },

    async size(key) {
      const { response } = await call('HEAD', key, '', { okStatus: [404] })
      return response.status === 404 ? null : lengthIn(response.headers.get('content-length'))
    },

    async remove(key) {
      await call('DELETE', key, '', { okStatus: [404] })
    },
  }
}
