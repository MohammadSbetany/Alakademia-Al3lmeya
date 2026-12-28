import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { SITE_NAME } from './audit-probe'
import { checkOutput } from './one-query-at-a-time'

export const root = fileURLToPath(new URL('../../..', import.meta.url))

export const NEXT = `${root}/node_modules/next/dist/bin/next`

/** Starts the production build on a free port, with the test database. `cwd`: the folder of another build */
export async function startBuiltServer(env: Record<string, string> = {}, { cwd = root, port = 0 } = {}) {
  if (!existsSync(`${cwd}/.next/BUILD_ID`)) throw new Error('Run `npm run build` first')
  const server = spawn(process.execPath, [NEXT, 'start', '--port', String(port)], {
    cwd,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      TRUSTED_IP_HEADER: 'x-real-ip',
      NEXT_TELEMETRY_DISABLED: '1',
      // STORAGE_LOCAL_DIR is the temporary folder of each-file.ts
      STORAGE_DRIVER: 'local',
      // The probe of audit-probe.ts knows the site by this name of its database connections
      PGAPPNAME: SITE_NAME,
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
      checkOutput(output)
    },
  }
}

type Login = { cookie: string; sent: number; open: number; renewed?: Promise<void> }
const logins = new Map<string, Login>()

/** False when the session has ended: it must stay so */
async function renew(login: Login): Promise<boolean> {
  const tokenHash = createHash('sha256').update(login.cookie.replace('session=', '')).digest('hex')
  const session = await db.session.findUnique({ where: { tokenHash } })
  if (!session) return false
  const { token } = await db.$transaction((tx) => createSession(tx, session.userId, null, false))
  login.cookie = `session=${token}`
  return true
}

const TEN_SECONDS = 10_000

async function startAgain(login: Login): Promise<void> {
  // The new session ends the old one, so the open requests come first
  while (login.open > 0) await wait(5)
  // Without a new session, the next ten seconds give new requests
  if (!(await renew(login))) await wait(TEN_SECONDS - (Date.now() % TEN_SECONDS) + 50)
  login.sent = 0
}

/**
 * fetch() for tests that send more requests with one login than the site answers in 10 seconds: 120, and only 60 when it is a page
 * loaded in advance (src/proxy.ts).
 * The person logs in again before that, also when the test sends hundreds of requests at once.
 * A request that is no GET counts twice: after a Server Action that ends with a redirect, the server itself asks for the
 * next page with the same cookie, and the limit counts that too.
 * `cookie` is always the first one of the person.
 * It returns when the whole body is there: a page that still streams would end with a redirect to the login after a new one.
 */
export async function fetchMany(address: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  const login = logins.get(cookie) ?? { cookie, sent: 0, open: 0 }
  logins.set(cookie, login)
  while (cookie && login.sent >= 50) {
    login.renewed ??= startAgain(login).finally(() => { login.renewed = undefined })
    await login.renewed
  }
  login.sent += ['GET', 'HEAD', undefined].includes(init.method) ? 1 : 2
  login.open++
  try {
    const response = await fetch(address, { ...init, headers: { ...(init.headers as Record<string, string>), cookie: login.cookie } })
    await response.clone().arrayBuffer()
    return response
  } finally {
    login.open--
  }
}
