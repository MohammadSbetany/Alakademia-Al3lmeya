import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { messages } from '@/lib/i18n'
import { newToken } from '@/lib/security'

// Who is counted (security-operations, design §2.1), and the answer 429 (§2.4). What Next.js really gives to the proxy is
// in tests/integration/built-limit.test.ts

const START = Date.parse('2026-12-27T08:00:00Z')
const EXAM_ID = '0193b1f0-1111-7000-8000-000000000001'
const ANSWERS = `/api/attempts/${EXAM_ID}/answers`
const IN_ADVANCE = { rsc: '1', 'next-router-prefetch': '1' }
const PAGE = '/student/dashboard'

let proxy: typeof import('@/proxy').proxy
let logged: ReturnType<typeof vi.spyOn>

beforeEach(async () => {
  vi.useFakeTimers({ now: START })
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/alakademia_test')
  vi.stubEnv('HMAC_SECRET', 'x'.repeat(32))
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  vi.stubEnv('STORAGE_DRIVER', 'local')
  vi.stubEnv('STORAGE_LOCAL_DIR', '/var/books')
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  // Empty counters
  vi.resetModules()
  ;({ proxy } = await import('@/proxy'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

type Asked = { token?: string; ip?: string | null; headers?: Record<string, string>; method?: string }

function ask(path: string, { token, ip = '203.0.113.5', headers = {}, method = 'GET' }: Asked = {}) {
  const all = new Headers({ host: 'academy.example', ...headers })
  if (token !== undefined) all.set('cookie', `session=${token}`)
  if (ip !== null) all.set('x-real-ip', ip)
  return proxy(new NextRequest(`https://academy.example${path}`, { method, headers: all }))
}
/** How many of `times` requests were answered */
const answered = (times: number, path: string, asked?: Asked) =>
  Array.from({ length: times }, () => ask(path, asked).status).filter((status) => status === 200).length

/** Waits for the next 10 seconds */
const pass = (ms = 10_000) => vi.setSystemTime(Date.now() + ms)

/** Uses requests in one window after the other, at most 120 in each */
function use(count: number, token: string, asked: Asked = {}) {
  for (let left = count; left > 0; left -= 120) {
    expect(answered(Math.min(left, 120), PAGE, { token, ...asked })).toBe(Math.min(left, 120))
    if (left > 120) pass()
  }
}

describe('a session', () => {
  it('gets 120 answers in 10 seconds, whatever it asks for', () => {
    const token = newToken()
    const asks: [string, Asked][] = [
      [PAGE, {}], ['/login', { method: 'POST', headers: { 'next-action': 'a' } }], ['/api/practice-exams/1/answers', { method: 'POST' }],
      ['/no-such-page', {}],
    ]
    const statuses = Array.from({ length: 121 }, (_, i) => ask(asks[i % 4][0], { token, ...asks[i % 4][1] }).status)
    expect(statuses.lastIndexOf(200)).toBe(119)
    expect(statuses[120]).toBe(429)
    pass()
    expect(ask(PAGE, { token }).status).toBe(200)
  })

  it('gets 600 answers in a minute', () => {
    const token = newToken()
    use(600, token)
    pass()
    const refused = ask(PAGE, { token })
    expect([refused.status, refused.headers.get('retry-after')]).toEqual([429, '10'])
    pass()
    expect(ask(PAGE, { token }).status).toBe(200)
  })

  it('gets the number of the setting', () => {
    vi.stubEnv('LIMIT_SESSION_PER_MINUTE', '300')
    const token = newToken()
    use(300, token)
    pass()
    expect(ask(PAGE, { token }).status).toBe(429)
  })

  it('gets no page in advance after half of the 10 seconds, and a click still works (1.4)', () => {
    const token = newToken()
    expect(answered(80, PAGE, { token, headers: IN_ADVANCE })).toBe(60)
    expect(answered(80, PAGE, { token })).toBe(60)
  })

  it('gets no page in advance after half of the minute', () => {
    const token = newToken()
    use(300, token)
    pass()
    expect(ask(PAGE, { token, headers: IN_ADVANCE }).headers.get('retry-after')).toBe('30')
    expect(ask(PAGE, { token }).status).toBe(200)
  })

  it('does not share its limit with another session of the same address', () => {
    const [one, other] = [newToken(), newToken()]
    expect(answered(121, PAGE, { token: one })).toBe(120)
    expect(answered(120, PAGE, { token: other })).toBe(120)
  })
})

describe('the requests of an exam (1.5)', () => {
  it.each([ANSWERS, `/api/attempts/${EXAM_ID}/page`, `/api/exams/${EXAM_ID}/attempt`])('%s: 240 in a minute', (path) => {
    const token = newToken()
    expect(answered(241, path, { token, method: 'PUT' })).toBe(240)
    expect(ask(path, { token }).headers.get('retry-after')).toBe('60')
  })

  it('and pages do not use up each other', () => {
    const [one, other] = [newToken(), newToken()]
    expect(answered(121, PAGE, { token: one })).toBe(120)
    expect(answered(240, ANSWERS, { token: one })).toBe(240)
    expect(answered(241, ANSWERS, { token: other })).toBe(240)
    expect(answered(120, PAGE, { token: other })).toBe(120)
  })

  it.each([`/exams/${EXAM_ID}`, `/exams/${EXAM_ID}/attempt`, '/api/attempts', `/api/exams/${EXAM_ID}`, `/x/api/attempts/${EXAM_ID}`])(
    '%s is not one of them', (path) => {
      const token = newToken()
      expect(answered(121, path, { token })).toBe(120)
      expect(ask(ANSWERS, { token }).status).toBe(200)
    })
})

describe('a visitor', () => {
  it('shares 3,000 answers in a minute with the others of the address, also with made-up tokens (1.3, 1.11)', () => {
    const own = newToken()
    const tokens = [undefined, '', 'wrong', 'ab12'.repeat(16), own.slice(0, 63) + (own.endsWith('0') ? '1' : '0')]
    let count = 0
    for (let i = 0; i < 3001; i++) {
      if (ask(i % 2 ? '/login' : ANSWERS, { token: tokens[i % 5] }).status === 200) count++
    }
    expect(count).toBe(3000)
    expect(ask('/login', { ip: '203.0.113.6' }).status).toBe(200)
    // 1.9: who is logged in at the same address
    expect(answered(120, PAGE, { token: newToken() })).toBe(120)
    pass(60_000)
    expect(ask('/login').status).toBe(200)
  })

  it('does not lose answers because of the logged-in users of the address', () => {
    vi.stubEnv('LIMIT_VISITORS_PER_MINUTE', '1500')
    for (let i = 0; i < 20; i++) expect(answered(100, PAGE, { token: newToken() })).toBe(100)
    expect(answered(1501, '/login')).toBe(1500)
  })

  it('is one with the whole IPv6 network', () => {
    vi.stubEnv('LIMIT_VISITORS_PER_MINUTE', '1500')
    let count = 0
    for (let i = 0; i < 1501; i++) if (ask('/login', { ip: `2001:db8:0:1::${i.toString(16)}` }).status === 200) count++
    expect(count).toBe(1500)
  })

  it('without a trusted address is answered, not counted, and logged once (1.12)', () => {
    expect(answered(3500, '/login', { ip: null })).toBe(3500)
    expect(answered(10, '/login', { ip: 'a visitor wrote this' })).toBe(10)
    expect(logged).toHaveBeenCalledTimes(1)
    expect(String(logged.mock.calls[0])).not.toContain('a visitor wrote this')
  })
})

it('refuses none of 500 students behind one address who log in, open the dashboard and start an exam in one minute (1.8)', () => {
  // What a browser sends, counted on the built site (design §11): 3 requests for the login, then the dashboard and the exam with
  // the pages that are loaded in advance, and the two requests that start the exam
  const refused: string[] = []
  const send = (path: string, asked: Asked) => { if (ask(path, asked).status !== 200) refused.push(path) }
  for (let student = 0; student < 500; student++) {
    vi.setSystemTime(START + student * 119)
    send('/login', {})
    send('/login', { method: 'POST', headers: { 'next-action': 'a' } })
    send('/login', { headers: { rsc: '1' } })
    const token = newToken()
    for (const path of [PAGE, `/exams/${EXAM_ID}`]) {
      send(path, { token })
      for (let i = 0; i < 10; i++) send('/student/exams', { token, headers: IN_ADVANCE })
    }
    send(`/api/exams/${EXAM_ID}/attempt`, { token, method: 'POST' })
    send(`/api/attempts/${EXAM_ID}/page`, { token, method: 'POST' })
  }
  expect(refused).toEqual([])
}, 30_000)

describe('what is not counted (1.1)', () => {
  const FREE = ['/icon.svg', '/apple-icon.png', '/manifest.webmanifest', '/api/health']

  it('is exactly four addresses', () => {
    const token = newToken()
    expect(answered(121, PAGE, { token })).toBe(120)
    for (const path of FREE) {
      expect(ask(`${path}?v=1`, { token }).status).toBe(200)
      for (const other of [`${path}/`, `${path}x`, `/x${path}`, '/api/health/alarms']) expect(ask(other, { token }).status).toBe(429)
      // A Server Action can be sent to any address
      expect(ask(path, { token, method: 'POST' }).status).toBe(429)
    }
  })

  it.each(['academy.example/icon.svg?', 'academy.example/icon.svg#', 'user@academy.example', ''])(
    'cannot be claimed with the Host header %j', (host) => {
      const token = newToken()
      expect(answered(121, '/icon.svg', { token, headers: { host } })).toBe(120)
    })
})

describe('the answer 429 (1.6)', () => {
  let token: string
  beforeEach(() => {
    token = newToken()
  })
  function refuse(path: string, headers: Record<string, string>) {
    vi.setSystemTime(START + 3_400)
    answered(120, PAGE, { token })
    return ask(path, { token, headers })
  }
  const path = `/exams/${EXAM_ID}?name=secret`

  it.each([
    ['a full load', { 'sec-fetch-mode': 'navigate' }],
    ['an old browser', { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }],
  ])('is a small Arabic page for %s', async (_case, headers) => {
    const answer = refuse(path, headers)
    expect(answer.status).toBe(429)
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      'retry-after': '7', 'cache-control': 'no-store', 'content-type': 'text/html; charset=utf-8',
      'content-security-policy': expect.stringMatching(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';.*frame-ancestors 'none'/),
    })
    const html = await answer.text()
    expect(html).toContain('<html lang="ar" dir="rtl">')
    expect(html).toContain(`<h1>${messages.auth.busy}</h1>`)
    expect(html).toContain('<a href="">')
    expect(html).not.toMatch(/<script|<style|style=/)
    for (const secret of [EXAM_ID, 'secret', token, '203.0.113.5']) expect(html).not.toContain(secret)
  })

  it.each([
    ['a click on a link', { rsc: '1', accept: '*/*', 'sec-fetch-mode': 'cors' }],
    ['a Server Action', { 'next-action': 'a', accept: 'text/x-component', 'sec-fetch-mode': 'cors' }],
    ['a program', {}],
  ])('is JSON for %s', async (_case, headers) => {
    const answer = refuse(path, headers)
    expect([answer.status, answer.headers.get('retry-after'), answer.headers.get('cache-control')]).toEqual([429, '7', 'no-store'])
    expect(answer.headers.get('content-type')).toBe('application/json')
    expect(answer.headers.get('set-cookie')).toBeNull()
    expect(await answer.json()).toEqual({ success: false, error: 'auth.busy' })
  })
})

describe('what the proxy adds and refuses besides the limit', () => {
  it('gives every request that goes on "private, no-store", the default of the API routes', () => {
    for (const path of [PAGE, ANSWERS, '/api/session']) {
      expect(ask(path, { token: newToken() }).headers.get('cache-control')).toBe('private, no-store')
    }
  })

  it('refuses the form of another site with one line in a minute, which has nothing of the request', async () => {
    const token = newToken()
    const form = (origin: string) => ask('/login?phone=0599123456', { token, method: 'POST', headers: { origin } })
    for (const origin of ['https://evil.example', 'null', 'nonsense']) {
      const answer = form(origin)
      expect([answer.status, answer.headers.get('cache-control'), await answer.text()]).toEqual([403, 'no-store', 'Forbidden'])
    }
    expect(logged.mock.calls).toEqual([['A form was refused: its Origin header is not the address of the site']])
    // The own site, and a program without an Origin header, go on to Next.js
    expect(form('https://academy.example').status).toBe(200)
    expect(ask('/login', { method: 'POST' }).status).toBe(200)
    // The routes under /api check the header themselves
    expect(ask(ANSWERS, { token, method: 'POST', headers: { origin: 'https://evil.example' } }).status).toBe(200)
  })
})
