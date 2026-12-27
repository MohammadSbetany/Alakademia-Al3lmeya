import './setup/next-mocks'
import { readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { root, startBuiltServer } from './setup/built-server'
import { createUser, newPerson } from './setup/people'

// Requests made by hand are no errors of the server: they must not start the alarm "server errors" or fill the log.
// That real errors still count is in built-alarms.test.ts. It needs `npm run build`

let server: Awaited<ReturnType<typeof startBuiltServer>>
beforeAll(async () => {
  server = await startBuiltServer()
}, 30_000)
afterAll(() => server?.stop())

const actions = Object.entries(
  JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8')).node as Record<string, { exportedName: string }>
).map(([id, { exportedName }]) => ({ id, name: exportedName }))
const loginId = actions.find(({ name }) => name === 'loginUser')!.id

function send(method: string, path: string, headers: Record<string, string> = {}, body = ''): Promise<number> {
  const { hostname, port } = new URL(server.url)
  return new Promise((resolve, reject) => {
    const sent = httpRequest({ hostname, port, method, path, headers: { host: `localhost:${port}`, 'x-real-ip': '10.8.0.1', ...headers } }, (answer) => {
      answer.resume().on('end', () => resolve(answer.statusCode!))
    })
    sent.on('error', reject).end(body)
  })
}

const TEXT = { 'content-type': 'text/plain;charset=UTF-8' }
const FORM = { 'content-type': 'multipart/form-data; boundary=x' }
const field = (name: string, value = '') => `--x\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n--x--\r\n`

it('refuses a form of another site before Next.js reads it', async () => {
  for (const origin of ['https://evil.example', 'null', 'nonsense']) {
    expect(await send('POST', '/login', { ...TEXT, origin, 'next-action': loginId }, '[]')).toBe(403)
    expect(await send('POST', '/login', { ...FORM, origin }, field('a'))).toBe(403)
  }
  expect(server.output().match(/Origin/gi)).toHaveLength(1)
  expect(server.output()).not.toMatch(/evil|nonsense/)
})

it('does not count broken requests of a visitor as errors, and writes one line a minute for each kind', async () => {
  const own = { origin: server.url }
  const action = { ...own, ...TEXT, 'next-action': loginId }
  const kinds: [string, () => Promise<number>][] = [
    ['an action with a broken text', () => send('POST', '/login', action, '{{{')],
    ['an action with references to nothing', () => send('POST', '/login', action, '["$F1","$Q2","$K9"]')],
    ['an action without values', () => send('POST', '/login', action, '[]')],
    ['an action with other values', () => send('POST', '/login', action, '[1,2,3]')],
    ['an action with a broken form', () => send('POST', '/login', { ...action, ...FORM }, 'garbage')],
    ['an action that is too large', () => send('POST', '/login', action, `"${'a'.repeat(1_200_000)}"`)],
    ['an unknown action', () => send('POST', '/login', { ...action, 'next-action': 'a'.repeat(42) }, '[]')],
    ['an action with a strange name', () => send('POST', '/login', { ...action, 'next-action': '../x' }, '[]')],
    ['a broken form', () => send('POST', '/login', { ...own, ...FORM }, 'garbage')],
    ['a form without an action', () => send('POST', '/login', { ...own, ...FORM }, field('a', '1'))],
    ['a form with an unknown action', () => send('POST', '/login', { ...own, ...FORM }, field(`$ACTION_ID_${'a'.repeat(42)}`))],
    ['TRACE', () => send('TRACE', '/login')],
    ['no path', () => send('GET', '*')],
  ]
  for (const [kind, ask] of kinds) {
    const before = server.output().length
    for (let round = 0; round < 3; round++) await ask()
    const lines = server.output().slice(before).split('\n').filter((line) => line.trim())
    expect(lines.length, `${kind}:\n${lines.join('\n')}`).toBeLessThanOrEqual(2)
  }
  expect(server.output()).not.toContain('The error was in')
}, 30_000)

it.each(['ADMIN', 'TEACHER', 'STUDENT'] as const)('no action fails with an error when the %s sends other values than the page', async (role) => {
  const user = await createUser(newPerson(), { role })
  let cookie = ''
  let sent = 0
  const failed: string[] = []
  const errors = () => server.output().split('The error was in').length
  for (const { id, name } of actions) {
    if (name === 'logoutUser') continue
    for (const body of ['[]', '[null,null,null]', '[1,"x",{"a":[]}]', '[{},{},{}]', '[[],[],[]]']) {
      // One action can be several requests inside the server, and the limit is 120 in ten seconds
      if (sent++ % 20 === 0) cookie = `session=${(await db.$transaction((tx) => createSession(tx, user.id, null, false))).token}`
      const before = errors()
      const answer = await fetch(`${server.url}/login`, {
        method: 'POST', body, redirect: 'manual', headers: { ...TEXT, cookie, origin: server.url, 'next-action': id, 'x-real-ip': '10.8.0.2' },
      })
      await answer.text()
      expect(answer.status, name).not.toBe(429)
      if (answer.status >= 500 || errors() > before) failed.push(`${name} ${body} ${answer.status}`)
    }
  }
  expect(failed).toEqual([])
}, 90_000)
