import './setup/next-mocks'
import { readdirSync, readFileSync } from 'node:fs'
import { request } from 'node:http'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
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
    ['a page that does not exist, with a login', 404, () => get('/no/such/page', { cookie })],
    ['the 403 page', 403, () => get('/403', { cookie })],
    ['the activation page, which was removed', 404, () => get('/activate')],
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
    for (const path of [script, '/fonts/IBMPlexSansArabic-Regular.woff2', '/images/logo.svg']) {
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

// Next.js answers these before the proxy of the site: `/login/` and `//login` become `/login`. So they have no headers of
// the site and no limit counts them, like TRACE (docs/deployment.md, "The proxy"). What matters is where they lead
describe('a redirect that Next.js makes itself, for a slash at the end, two slashes or a backslash', () => {
  /** The path exactly as it is written here: fetch() would clean it up first */
  const raw = (path: string) => new Promise<{ status: number; location?: string; refresh?: string; text: string }>((resolve, reject) => {
    const { hostname, port } = new URL(server.url)
    request({ hostname, port, path, headers: { 'x-real-ip': '10.8.1.1' } }, (answer) => {
      let text = ''
      answer.setEncoding('utf8').on('data', (part) => (text += part)).on('end', () =>
        resolve({ status: answer.statusCode!, location: answer.headers.location, refresh: answer.headers.refresh as string | undefined, text }))
    }).on('error', reject).end()
  })

  it.each([
    '/login/', '/login/?next=//evil.example/', '//evil.example/', '//evil.example', '///evil.example//', '/\\evil.example/',
    '/\\/evil.example/', '/\\\\evil.example', '/.//evil.example/', '/x/..//evil.example/', '//evil.example/..', '//@evil.example/',
    '//evil.example\\@localhost/', '//localhost@evil.example/', '/http://evil.example/', '/https:\\\\evil.example/',
    '/%5c%5cevil.example/', '/%2f%2fevil.example/', '/%09/evil.example/', '//%0d%0aSet-Cookie:x=1/',
    '/%0d%0aLocation:%20https://evil.example/', '/<script>alert(1)</script>/', '/"onmouseover="alert(1)/',
  ])('stays on the site, and repeats no sign of HTML: %s', async (path) => {
    const { status, location, refresh, text } = await raw(path)
    expect(status).toBe(308)
    // One slash, and then neither a slash nor a backslash: a browser reads this as a path of the same site
    expect(location).toMatch(/^\/(?![/\\])/)
    expect(location).not.toMatch(/[<>"\s]/)
    expect(refresh).toBe(`0;url=${location}`)
    expect(text).toBe(location)
  })
})

describe('the answers of pages', () => {
  it('show a private page without private data', async () => {
    const html = await (await get('/student/dashboard', { cookie })).text()
    expect(html).toContain(messages.dashboard.welcome)
    expect(html).not.toContain(person.phoneNumber)
    expect(html).not.toContain(person.idNumber)
    expect(html).not.toContain(computeIdNumberHmac(person.idNumber))
    expect(html).not.toContain(cookie.split('=')[1])
  })

  it('show an Arabic page for an address that does not exist', async () => {
    const html = await (await get('/no/such/page')).text()
    expect(html).toContain(messages.notFound.title)
    expect(html).toContain('href="/"')
    expect(html).not.toContain('<nav')
  })

  it('have the navigation there, for a person who is logged in', async () => {
    const response = await get('/no/such/page', { cookie })
    expect(response.status).toBe(404)
    const html = await response.text()
    expect(html).toContain(`<title>${messages.notFound.title}</title>`)
    expect(html).toContain('href="/student/dashboard"')
    expect((await fetch(`${withoutDatabase.url}/no/such/page`, { headers: { cookie } })).status).toBe(404)
  })

  it('have the status 403 when something is not allowed, the same for every kind of ID', async () => {
    const answers = await Promise.all(['x', '%00', '00000000-0000-4000-8000-000000000000'].map((id) => get(`/student/classes/${id}`, { cookie })))
    for (const { status, headers } of answers) expect([status, headers.get('location')]).toEqual([307, '/403'])
    const response = await get('/403', { cookie })
    expect(response.status).toBe(403)
    expect(await response.text()).toContain(messages.auth.forbidden)
    // Without a login the redirect wins
    const visitor = await get('/403')
    expect([visitor.status, visitor.headers.get('location')]).toEqual([307, '/login'])
  })

  it('are Arabic also for an address that Next.js cannot read', async () => {
    const response = await get('/admin/classes/%FF')
    expect(response.status).toBe(400)
    const html = await response.text()
    expect(html).toMatch(/<html lang="ar" dir="rtl">/)
    expect(html).toContain(messages.notFound.title)
    expect(html.replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]+>/g, ' ')).not.toMatch(/[A-Za-z]{2}/)
  })
})

describe('the log of the server', () => {
  it('has the name, the code, the place and the route of an error, but no details', async () => {
    const before = withoutDatabase.output().length
    const query = 'phone=0599123456'
    await fetch(`${withoutDatabase.url}/student/dashboard?${query}`, { headers: { cookie } })
    const logged = () => withoutDatabase.output().slice(before)
    await vi.waitFor(() => expect(logged()).toContain('/student/dashboard'))

    expect(logged()).toMatch(/PrismaClientKnownRequestError \w+\n\s+at /)
    // The message and the other properties of the error
    expect(logged()).not.toMatch(/invocation|reach database|meta:|clientVersion|digest/)
    expect(logged()).not.toContain(query)
    expect(logged()).not.toContain(cookie.split('=')[1])
  })
})

describe('a Server Action', () => {
  /** Sends a form in the way the browser code of React does it */
  function send(action: string, path: string, fields: Record<string, string>, headers: Record<string, string>) {
    const manifest = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
    const actions = Object.entries(manifest.node as Record<string, { exportedName: string }>)
    const [id] = actions.find(([, { exportedName }]) => exportedName === action)!
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.set(`_1_${name}`, value)
    body.set('0', '[null,"$K1"]')
    return fetch(server.url + path, { method: 'POST', headers: { 'next-action': id, ...headers }, body })
  }

  // A visitor without an account
  async function logIn(headers: Record<string, string>) {
    const { ipAddress, ...visitor } = newPerson()
    const response = await send('loginUser', '/login', visitor, { 'x-real-ip': ipAddress, ...headers })
    const attempts = await db.loginAttempt.count({ where: { phoneNumber: visitor.phoneNumber } })
    return { response, attempts, visitor }
  }

  it('logs in with a new token, which is only in a safe cookie', async () => {
    const { ipAddress, ...member } = newPerson()
    await createUser({ ipAddress, ...member })
    const chosen = 'a'.repeat(64)
    const headers = { origin: server.url, 'x-real-ip': ipAddress, cookie: `session=${chosen}` }
    const response = await send('loginUser', '/login', member, headers)

    const setCookie = response.headers.getSetCookie()
    const own = setCookie.filter((cookie) => cookie.startsWith('session='))
    expect(own).toHaveLength(1)
    // The others only delete the search texts of the person before
    for (const cookie of setCookie) if (cookie !== own[0]) expect(cookie).toMatch(/^[\w-]+=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/)
    const [value, ...attributes] = own[0].split('; ')
    const token = value.match(/^session=([0-9a-f]{64})$/)?.[1]
    expect(attributes).toEqual(expect.arrayContaining(['HttpOnly', 'Secure', 'SameSite=lax', 'Path=/']))
    // A token that someone else put in the browser is not used
    expect(token).not.toBe(chosen)
    expect((await get('/student/dashboard', { cookie: `session=${chosen}` })).status).toBe(307)
    expect((await get('/student/dashboard', { cookie: `session=${token}` })).status).toBe(200)

    expect(response.headers.get('cache-control')).toContain('no-store')
    const answer = JSON.stringify([...response.headers].filter(([name]) => name !== 'set-cookie')) + (await response.text())
    for (const secret of [token!, member.idNumber, member.phoneNumber, computeIdNumberHmac(member.idNumber)]) {
      expect(answer).not.toContain(secret)
    }
  })

  it('runs for the own site, and its answer is not cached', async () => {
    const { response, attempts, visitor } = await logIn({ origin: server.url })
    expect(response.status).toBe(200)
    const answer = JSON.stringify([...response.headers]) + (await response.text())
    expect(answer).toContain('auth.invalidCredentials')
    // The numbers that were typed stay in the browser
    for (const secret of [visitor.idNumber, visitor.phoneNumber, computeIdNumberHmac(visitor.idNumber)]) {
      expect(answer).not.toContain(secret)
    }
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(attempts).toBe(1)
  })

  it.each(['https://evil.example', 'null', 'http://localhost:1', 'http://localhost.evil.example'])(
    'does not run for the origin %s',
    async (origin) => {
      const { response, attempts } = await logIn({ origin })
      expect(response.status).toBe(403)
      expect(await response.text()).not.toContain('auth.')
      expect(attempts).toBe(0)
    }
  )

  // Not a form of another site: browsers always send Origin with a POST. Other programs can write any Origin.
  it('runs without an origin', async () => {
    expect((await logIn({})).attempts).toBe(1)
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
    expect(code).toContain(messages.account.idNumberInvalid)

    const serverOnly = [
      'HMAC_SECRET', 'DATABASE_URL', 'TRUSTED_IP_HEADER', 'postgresql://', 'createHmac', 'Prisma',
      'idNumberHmac', 'id_number_hmac', 'tokenHash', 'pg_advisory',
      'STORAGE_LOCAL_DIR', 'S3_ENDPOINT', 'S3_SECRET_ACCESS_KEY',
      'rate_limit_locks', 'login_rate_limited', 'phone-id:',
    ]
    expect(serverOnly.filter((text) => code.includes(text))).toEqual([])
  })
})
