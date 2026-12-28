// The site and the browsers of `npm run measure:exam`
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import http from 'node:http'
import { connect, type Socket } from 'node:net'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
/** The same as behind a real proxy: the site believes only this header */
const IP_HEADER = 'x-real-ip'

export const isBuilt = () => existsSync(`${root}/.next/BUILD_ID`)

export type Site = {
  address: URL
  /** The lines of its log since the last call. After the start it writes only problems */
  newLines: () => string[]
  /** For each address of a visitor: the open requests, now and at most */
  open: Map<string, { now: number; most: number }>
  stop: () => Promise<void>
}

/** Starts the built site once more beside the real one, on a free port (or on `port`) that only this computer reaches */
export async function startSite(databaseUrl: string, secret: string, storageDir: string, port = 0): Promise<Site> {
  const { OWNER_DATABASE_URL: _owner, MEASURE_DATABASE_URL: _measure, ...env } = process.env
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: root,
    env: {
      ...env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      DATABASE_URL: databaseUrl,
      // Next.js reads the file .env too. A value that is set here wins, also an empty one
      HMAC_SECRET: secret,
      HMAC_SECRET_EXTRA: '',
      TRUSTED_IP_HEADER: IP_HEADER,
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
    },
  })
  const closed = new Promise<void>((resolve) => server.on('close', () => resolve()))
  // Also when this script is stopped with Ctrl+C
  process.on('exit', () => server.kill())

  let output = ''
  const address = await new Promise<URL>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk
      const found = output.match(/http:\/\/127\.0\.0\.1:\d+/)
      if (found && output.includes('Ready')) resolve(new URL(found[0]))
    }
    server.stdout.on('data', read)
    server.stderr.on('data', read)
    server.on('close', () => reject(new Error('The site did not start')))
  }).catch((error: Error) => {
    console.error(output)
    throw error
  })
  return {
    address,
    open: new Map(),
    newLines() {
      const lines = output.split('\n').filter((line) => line.trim() !== '')
      output = ''
      return lines
    },
    async stop() {
      server.kill()
      await closed
    },
  }
}

export type Answer = {
  /** 0: no answer */
  status: number
  text: string
  headers: http.IncomingHttpHeaders
  ms: number
}
type Request = { method?: string; ip: string; cookie?: string; headers?: Record<string, string>; body?: string | Buffer; socket?: Socket }

/** One request of a browser, as the proxy passes it on. After 30 seconds nobody waits any more */
export function ask({ address, open }: Site, path: string, { method = 'GET', ip, cookie, headers, body, socket }: Request): Promise<Answer> {
  const start = performance.now()
  const count = open.get(ip) ?? { now: 0, most: 0 }
  open.set(ip, count)
  count.most = Math.max(count.most, ++count.now)
  return new Promise<Answer>((resolve) => {
    const end = (status: number, text: string, from: http.IncomingHttpHeaders = {}) =>
      resolve({ status, text, headers: from, ms: performance.now() - start })
    const request = http.request({
      hostname: address.hostname, port: address.port, path, method,
      ...(socket ? { createConnection: () => socket } : { agent: false }),
      headers: {
        host: address.host, origin: address.origin, [IP_HEADER]: ip, connection: 'close', ...(cookie && { cookie }), ...headers,
        ...(body !== undefined && { 'content-length': String(Buffer.byteLength(body)) }),
      },
      signal: AbortSignal.timeout(30_000),
    }, (response) => {
      let text = ''
      response.setEncoding('utf8').on('data', (part) => (text += part))
      response.on('end', () => end(response.statusCode!, text, response.headers))
      response.on('error', (error) => end(0, String((error as NodeJS.ErrnoException).code)))
    })
    request.on('error', (error) => end(0, String((error as NodeJS.ErrnoException).code ?? error.name))).end(body)
  }).finally(() => count.now--)
}

export const askJson = (site: Site, method: 'POST' | 'PUT', path: string, body: object, who: Pick<Request, 'ip' | 'cookie' | 'socket'>) =>
  ask(site, path, { ...who, method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

/**
 * Opens one connection for each request before all of them are sent at the same moment. A Mac accepts only about a hundred
 * new ones at once, and behind a proxy the site never gets them like this. So the wait for it is not measured
 */
export async function openConnections({ address }: Site, count: number): Promise<Socket[]> {
  const open = () => new Promise<Socket>((resolve, reject) => {
    const socket = connect(Number(address.port), address.hostname, () => resolve(socket)).on('error', reject)
  })
  const sockets: Socket[] = []
  while (sockets.length < count) {
    sockets.push(...(await Promise.all(Array.from({ length: Math.min(50, count - sockets.length) }, open))))
  }
  return sockets
}

const decode = (text: string) => text.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&')

/** Sends the form of the login page like a browser whose JavaScript has not loaded yet: Next.js accepts both ways */
export async function sendLogin(site: Site, path: string, page: string, numbers: { phoneNumber: string; idNumber: string }, ip: string): Promise<Answer> {
  const form = new FormData()
  for (const [input] of page.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const value = (name: string) => decode(input.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? '')
    form.set(value('name'), value('value'))
  }
  for (const [name, value] of Object.entries(numbers)) form.set(name, value)
  const encoded = new Response(form)
  const headers = { 'content-type': encoded.headers.get('content-type')!, accept: 'text/html' }
  return ask(site, path, { method: 'POST', ip, headers, body: Buffer.from(await encoded.arrayBuffer()) })
}
