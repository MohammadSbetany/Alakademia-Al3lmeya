import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttpServer, request, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** What this proxy does instead of the right thing. Everything is optional */
export type Mistakes = {
  /** Changes the headers of a visitor before the site gets them. It runs after the right work */
  request?: (sent: OutgoingHttpHeaders, visitor: IncomingHttpHeaders) => void
  /** Changes the headers of the site before the visitor gets them */
  response?: (headers: IncomingHttpHeaders) => void
  /** Answers http without a redirect */
  http?: (request: IncomingMessage, response: ServerResponse) => void
  /** Keeps the first answer of every page */
  cache?: boolean
}

export const VISITOR = '203.0.113.50'

/**
 * The proxy of a host, for tests: https and http on one port of this computer, with an own certificate.
 * `mistakes` can be changed while it runs. `certificate` is a file for NODE_EXTRA_CA_CERTS.
 */
export async function startHostProxy(target: string) {
  const folder = mkdtempSync(join(tmpdir(), 'alakademia_test_proxy_'))
  const [keyFile, certificate] = [join(folder, 'key.pem'), join(folder, 'certificate.pem')]
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', keyFile, '-out', certificate,
  ], { stdio: 'pipe' })

  const proxy = { url: '', certificate, keyFile, mistakes: {} as Mistakes, stop: async () => {} }
  const kept = new Map<string, { status: number; headers: IncomingHttpHeaders; body: Buffer }>()

  const secure = createHttpsServer({ key: readFileSync(keyFile), cert: readFileSync(certificate) }, (visitor, answer) => {
    const { mistakes } = proxy
    const name = `${visitor.method} ${visitor.url}`
    const old = kept.get(name)
    if (mistakes.cache && old) return void answer.writeHead(old.status, { ...old.headers, age: '1' }).end(old.body)

    const headers: OutgoingHttpHeaders = {
      ...visitor.headers, 'x-real-ip': VISITOR, 'x-forwarded-for': VISITOR,
      'x-forwarded-host': visitor.headers.host, 'x-forwarded-proto': 'https',
    }
    mistakes.request?.(headers, visitor.headers)
    const sent = request(target + visitor.url, { method: visitor.method, headers }, async (received) => {
      const body = Buffer.concat(await received.toArray())
      const answered = { ...received.headers }
      delete answered['transfer-encoding']
      mistakes.response?.(answered)
      if (mistakes.cache && visitor.method === 'GET') kept.set(name, { status: received.statusCode!, headers: answered, body })
      answer.writeHead(received.statusCode!, answered).end(body)
    })
    sent.on('error', () => answer.writeHead(502).end())
    visitor.pipe(sent)
  })
  const plain = createHttpServer((visitor, answer) => {
    if (proxy.mistakes.http) return proxy.mistakes.http(visitor, answer)
    answer.writeHead(308, { location: `https://${visitor.headers.host}${visitor.url}` }).end()
  })

  // The first byte of TLS is 22
  const door = createServer((socket) => {
    socket.on('error', () => socket.destroy())
    socket.once('data', (first) => {
      socket.pause()
      socket.unshift(first)
      ;(first[0] === 22 ? secure : plain).emit('connection', socket)
      process.nextTick(() => socket.resume())
    })
  })
  await once(door.listen(0, 'localhost'), 'listening')
  proxy.url = `https://localhost:${(door.address() as AddressInfo).port}`
  proxy.stop = async () => {
    door.close()
    secure.closeAllConnections()
    plain.closeAllConnections()
    rmSync(folder, { recursive: true, force: true })
  }
  return proxy
}
