// The site for the tests on real phones (docs/phone-test.md): npm run phone:site
// It is the built site, as it will run later. The development server is no good for this: 40 seconds after a phone loses the
// connection, it loads the page again, and the phone then shows only its own error page
import { execFileSync, spawn } from 'node:child_process'
import { createServer, request as httpRequest, type Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { env, parseEnv } from '@/lib/config/env'
import { refusedDatabase } from './dev-seed/local'

// Another one: npm run phone:site -- 3200
const PORT = Number(process.argv[2]) || 3000
/** Only this computer reaches it */
const SITE_PORT = PORT + 999
const NEXT = resolve(import.meta.dirname, '../node_modules/next/dist/bin/next')

/**
 * Stands before the built site, as the host would. Without https a browser throws a Secure cookie away, so nobody could log in:
 * it takes that word out. Only for test data in your own Wi-Fi, never for a real site
 */
export function startPhoneProxy(port: number, sitePort: number, host = '0.0.0.0'): Promise<Server> {
  const server = createServer((request, response) => {
    const { url: path, method, socket } = request
    const headers: NodeJS.Dict<string | string[]> = { ...request.headers, 'x-real-ip': socket.remoteAddress }
    delete headers['x-forwarded-host']
    const forward = httpRequest({ host: '127.0.0.1', port: sitePort, path, method, headers }, (answer) => {
      const cookies = answer.headers['set-cookie']?.map((cookie) => cookie.replace(/;\s*Secure/i, ''))
      response.writeHead(answer.statusCode!, { ...answer.headers, ...(cookies && { 'set-cookie': cookies }) })
      answer.on('error', () => response.destroy()).pipe(response)
    })
    forward.on('error', () => response.destroy())
    response.on('close', () => forward.destroy())
    request.pipe(forward)
  })
  // The upload of a large book takes longer than the 5 minutes of Node.js
  server.requestTimeout = 0
  return new Promise((ready, failed) => server.once('error', failed).listen(port, host, () => ready(server)))
}

/** The addresses of this computer in the Wi-Fi or on a cable. Not those of a VPN */
const addresses = () =>
  Object.entries(networkInterfaces())
    .filter(([name]) => /^(en|eth|wl)/.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter(({ family, internal, address }) => family === 'IPv4' && !internal && !address.startsWith('169.254.'))
    .map(({ address }) => address)

async function main(): Promise<string | void> {
  const parsed = parseEnv(process.env)
  if (!parsed.success) return parsed.error
  // The test accounts are public, so nothing else may be open in the Wi-Fi
  const refused = refusedDatabase(env.DATABASE_URL, 'The site for the phones')
  if (refused) return refused

  // First, so that a used port is known before the long build
  const proxy = await startPhoneProxy(PORT, SITE_PORT).catch(() => null)
  if (!proxy) return `Port ${PORT} is used. Stop the other server (npm run dev) first, then start this again.`
  const own = { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' } as const
  try {
    execFileSync('npm', ['run', 'build'], { stdio: 'inherit', env: { ...process.env, ...own } })
  } catch {
    proxy.close()
    return 'The site could not be built. Copy the lines above to Claude.'
  }

  const site = spawn(process.execPath, [NEXT, 'start', '--hostname', '127.0.0.1', '--port', String(SITE_PORT)], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env, ...own,
      TRUSTED_IP_HEADER: 'x-real-ip',
      STORAGE_DRIVER: env.STORAGE_DRIVER,
      STORAGE_LOCAL_DIR: resolve(env.STORAGE_LOCAL_DIR),
    },
  })
  site.stdout.on('data', (text: Buffer) => {
    if (!text.includes('Ready')) return
    const found = addresses()
    if (found.length === 0) console.log('\nThis computer is in no Wi-Fi. Connect it, stop with Control + C, and start again.')
    for (const address of found) console.log(`\nReady. Open on the phones: http://${address}:${PORT}/login`)
    console.log(`On this computer: http://localhost:${PORT}/login\nStop with Control + C.`)
  })
  site.on('exit', (code) => {
    process.exitCode = code ?? 0
    proxy.close()
    proxy.closeAllConnections()
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => site.kill())
}

if (import.meta.main) {
  const problem = await main()
  if (problem) {
    console.error(problem)
    process.exitCode = 1
  }
}
