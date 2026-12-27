import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'

export const root = fileURLToPath(new URL('../../..', import.meta.url))

/** Starts the production build on a free port, with the test database */
export async function startBuiltServer(env: Record<string, string> = {}) {
  if (!existsSync(`${root}/.next/BUILD_ID`)) throw new Error('Run `npm run build` first')
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--port', '0'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      TRUSTED_IP_HEADER: 'x-real-ip',
      NEXT_TELEMETRY_DISABLED: '1',
      // STORAGE_LOCAL_DIR is the temporary folder of each-file.ts
      STORAGE_DRIVER: 'local',
      ...env,
    },
  })
  const closed = new Promise<void>((resolve) => server.on('close', () => resolve()))

  let output = ''
  const url = await new Promise<string>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk
      const address = output.match(/http:\/\/localhost:\d+/)
      if (address && output.includes('Ready')) resolve(address[0])
    }
    server.stdout.on('data', read)
    server.stderr.on('data', read)
    server.on('close', () => reject(new Error(`The server stopped:\n${output}`)))
  })

  return {
    url,
    pid: server.pid!,
    output: () => output,
    async stop() {
      server.kill()
      await closed
    },
  }
}

type Login = { cookie: string; sent: number; open: number; renewed?: Promise<void> }
const logins = new Map<string, Login>()

async function renew(login: Login): Promise<void> {
  const tokenHash = createHash('sha256').update(login.cookie.replace('session=', '')).digest('hex')
  const session = await db.session.findUnique({ where: { tokenHash } })
  if (!session) return // It has ended, and must stay so
  const { token } = await db.$transaction((tx) => createSession(tx, session.userId, null, false))
  login.cookie = `session=${token}`
}

/**
 * fetch() for tests that send more requests with one login than the site answers (120 in 10 seconds, src/proxy.ts).
 * The person logs in again before that, but never while one of the own requests is open: the new session ends the old one.
 * `cookie` is always the first one of the person.
 */
export async function fetchMany(address: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  const login = logins.get(cookie) ?? { cookie, sent: 0, open: 0 }
  logins.set(cookie, login)
  if (cookie && login.sent >= 100 && login.open === 0 && !login.renewed) {
    login.sent = 0
    login.renewed = renew(login).finally(() => { login.renewed = undefined })
  }
  await login.renewed
  login.sent++
  login.open++
  try {
    return await fetch(address, { ...init, headers: { ...(init.headers as Record<string, string>), cookie: login.cookie } })
  } finally {
    login.open--
  }
}
