import './setup/next-mocks'
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { computeIdNumberHmac } from '@/lib/security'
import { root, startBuiltServer } from './setup/built-server'
import { createUser, newPerson } from './setup/people'

// The real responses of the production build, as a browser gets them

let server: Awaited<ReturnType<typeof startBuiltServer>>
let withoutDatabase: typeof server
const person = newPerson()
let cookie = ''

beforeAll(async () => {
  const user = await createUser(person, { role: 'STUDENT' })
  const { token } = await db.$transaction((tx) => createSession(tx, user.id, null, false))
  cookie = `session=${token}`
  server = await startBuiltServer()
  // Nothing listens on port 1
  withoutDatabase = await startBuiltServer({ DATABASE_URL: 'postgresql://localhost:1/alakademia_test' })
}, 30_000)

afterAll(async () => {
  await server?.stop()
  await withoutDatabase?.stop()
})

const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(server.url + path, { headers, redirect: 'manual' })

/** The directives of the policy by name */
function policyOf(response: Response): Record<string, string[]> {
  const policy = response.headers.get('content-security-policy') ?? ''
  return Object.fromEntries(
    policy.split(';').map((directive) => {
      const [name, ...values] = directive.trim().split(/\s+/)
      return [name, values]
    })
  )
}

const nonceOf = (response: Response) =>
  policyOf(response)['script-src']?.map((value) => value.match(/^'nonce-(.+)'$/)?.[1]).find(Boolean)

describe('the security headers', () => {
  const answers: [string, number, () => Promise<Response>][] = [
    ['a public page', 200, () => get('/login')],
    ['a private page', 200, () => get('/student/dashboard', { cookie })],
    ['a redirect to the login page', 307, () => get('/student/dashboard')],
    ['a redirect to the 403 page', 307, () => get('/admin/dashboard', { cookie })],
    ['a page that does not exist', 404, () => get('/no/such/page')],
    ['a page that fails', 500, () => fetch(`${withoutDatabase.url}/student/dashboard`, { headers: { cookie } })],
    ['a page that is loaded in advance', 200, () => get('/login', { purpose: 'prefetch', 'next-router-prefetch': '1' })],
  ]

  it.each(answers)('are right for %s', async (_case, status, request) => {
    const response = await request()
    expect(response.status).toBe(status)
    const nonce = nonceOf(response)
    // At least 128 random bits
    expect(Buffer.from(nonce ?? '', 'base64').length).toBeGreaterThanOrEqual(16)
    expect(policyOf(response)).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"],
      'style-src': ["'self'", `'nonce-${nonce}'`],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'none'"],
    })
    expect(response.headers.get('cache-control')).toContain('no-store')
    expectCommonHeaders(response)

    // Every script has the nonce, or the browser would not run it
    const html = await response.text()
    const scripts = html.match(/<script\b[^>]*>/g) ?? []
    for (const script of scripts) expect(script).toContain(`nonce="${nonce}"`)
    if (response.headers.get('content-type')?.includes('html') && status !== 307) {
      expect(scripts.length).toBeGreaterThan(0)
      // The policy would block these
      expect(html).not.toMatch(/<[^>]+ (style|on\w+)=/)
    }
  })

  it('have a new nonce for each request', async () => {
    const nonces = await Promise.all(Array.from({ length: 10 }, async () => nonceOf(await get('/login'))))
    expect(new Set(nonces).size).toBe(10)
  })

  it('do not take the policy or the nonce from the request', async () => {
    const policy = "script-src 'nonce-chosen-by-attacker'"
    const response = await get('/login', { 'content-security-policy': policy, 'x-nonce': 'chosen-by-attacker' })
    expect(response.headers.get('content-security-policy')).not.toContain('attacker')
    expect(await response.text()).not.toContain('chosen-by-attacker')
  })

  it('are also sent with files, which may be cached', async () => {
    const script = (await (await get('/login')).text()).match(/\/_next\/static\/[^"]+\.js/)![0]
    for (const path of [script, '/fonts/IBMPlexSansArabic-Regular.woff2']) {
      const response = await get(path)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).not.toContain('no-store')
      expectCommonHeaders(response)
    }
  })

  function expectCommonHeaders({ headers }: Response) {
    expect(headers.get('x-content-type-options')).toBe('nosniff')
    expect(headers.get('referrer-policy')).toBe('same-origin')
    expect(headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=(), payment=()')
    expect(headers.get('strict-transport-security')).toBe('max-age=31536000')
    expect(headers.has('x-powered-by')).toBe(false)
  }
})

describe('the answers of pages', () => {
  it('show a private page without private data', async () => {
    const html = await (await get('/student/dashboard', { cookie })).text()
    expect(html).toContain(messages.dashboard.studentSoon)
    expect(html).not.toContain(person.phoneNumber)
    expect(html).not.toContain(person.idNumber)
    expect(html).not.toContain(computeIdNumberHmac(person.idNumber))
    expect(html).not.toContain(cookie.split('=')[1])
  })

  it('show an Arabic page for an address that does not exist', async () => {
    const html = await (await get('/no/such/page')).text()
    expect(html).toContain(messages.notFound.title)
    expect(html).toContain('href="/"')
  })
})

describe('a Server Action', () => {
  // A wrong code, sent in the way the browser code of React does it
  async function activate(headers: Record<string, string>) {
    const visitor = newPerson()
    const manifest = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
    const actions = Object.entries(manifest.node as Record<string, { exportedName: string }>)
    const [id] = actions.find(([, { exportedName }]) => exportedName === 'activateAccount')!

    const body = new FormData()
    const fields = { ...visitor, code: '123456', password: 'a password', passwordConfirmation: 'a password' }
    for (const [name, value] of Object.entries(fields)) body.set(`_1_${name}`, value)
    body.set('0', '[null,"$K1"]')
    const response = await fetch(`${server.url}/activate`, {
      method: 'POST',
      headers: { 'next-action': id, 'x-real-ip': visitor.ipAddress, ...headers },
      body,
    })
    const attempts = await db.loginAttempt.count({ where: { phoneNumber: visitor.phoneNumber } })
    return { response, attempts }
  }

  it('runs for the own site, and its answer is not cached', async () => {
    const { response, attempts } = await activate({ origin: server.url })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('activation.codeInvalid')
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(attempts).toBe(1)
  })

  it.each(['https://evil.example', 'null', 'http://localhost:1', 'http://localhost.evil.example'])(
    'does not run for the origin %s',
    async (origin) => {
      const { response, attempts } = await activate({ origin })
      expect(response.status).toBe(500)
      expect(await response.text()).not.toContain('activation.')
      expect(attempts).toBe(0)
    }
  )

  // Not a form of another site: browsers always send Origin with a POST. Other programs can write any Origin.
  it('runs without an origin', async () => {
    expect((await activate({})).attempts).toBe(1)
  })
})

describe('the files for the browser', () => {
  it('contain no secrets and no server code', () => {
    const dir = `${root}/.next/static`
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(js|css|map|json)$/.test(file))
    expect(files.length).toBeGreaterThan(3)
    expect(files.filter((file) => file.endsWith('.map'))).toEqual([])
    const code = files.map((file) => readFileSync(`${dir}/${file}`, 'utf8')).join('\n')
    // The forms are in there, so the search looks at the right files
    expect(code).toContain(messages.activation.passwordMismatch)

    const serverOnly = [
      'HMAC_SECRET', 'DATABASE_URL', 'TRUSTED_IP_HEADER', 'postgresql://', 'createHmac', 'argon2', 'Prisma',
      'idNumberHmac', 'id_number_hmac', 'passwordHash', 'password_hash', 'codeHash', 'tokenHash', 'pg_advisory',
      'rate_limit_locks', 'login_rate_limited', 'phone-id:',
    ]
    expect(serverOnly.filter((text) => code.includes(text))).toEqual([])
  })
})
