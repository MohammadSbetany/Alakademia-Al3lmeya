import './setup/next-mocks'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { newToken, computeIdNumberHmac } from '@/lib/security'
import { root, startBuiltServer } from './setup/built-server'
import { execute, giveSiteRights, startCluster, type Cluster } from './setup/cluster'
import { startDatabaseProxy } from './setup/database-proxy'
import { migrate } from './setup/migrate'

// The memory of the alarms in the production build: what one part of the site notes, the others must see.
// The site runs as the app role, so its configuration is right. It needs `npm run build`

const DATABASE = 'site'
const ADMIN = { id: randomUUID(), phoneNumber: '0599123456', idNumber: '912345678' }
let cluster: Cluster
const token = newToken()

beforeAll(async () => {
  cluster = await startCluster()
  await execute(cluster.url('owner', 'postgres'), `CREATE DATABASE ${DATABASE}`)
  migrate(cluster.url('owner', DATABASE))
  await giveSiteRights(cluster.url('owner', DATABASE))
  const app = cluster.url('app', DATABASE)
  await execute(app, `INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    VALUES ('${ADMIN.id}', 'مدير', '${ADMIN.phoneNumber}', '${computeIdNumberHmac(ADMIN.idNumber)}', '5678', 'ADMIN', now())`)
  await execute(app, `INSERT INTO sessions (id, user_id, token_hash, expires_at)
    VALUES (gen_random_uuid(), '${ADMIN.id}', '${createHash('sha256').update(token).digest('hex')}', now() + interval '1 day')`)
  await execute(cluster.url('backup', DATABASE), `INSERT INTO backup_notes VALUES ('database', 1, now())`)
})
afterAll(() => cluster?.stop())

it('works on the built site without a login, also when the database is off or says nothing', async () => {
  const database = await startDatabaseProxy({ mode: 'refuse' })
  const server = await startBuiltServer({ DATABASE_URL: database.through(cluster.url('app', DATABASE)) })
  const headers = { 'x-real-ip': '10.7.0.2' }
  const ask = async (path: string, init: RequestInit = {}) => {
    const start = performance.now()
    const response = await fetch(server.url + path, { ...init, headers })
    const text = await response.text()
    return { status: response.status, text, cache: response.headers.get('cache-control'), ms: performance.now() - start }
  }
  try {
    for (const mode of ['refuse', 'silent'] as const) {
      database.set(mode)
      // The fastest of three, because a busy computer can make one answer slow. Waiting for the database would make all three slow
      const times: number[] = []
      for (let round = 0; round < 3; round++) {
        const health = await ask('/api/health')
        expect(health).toMatchObject({ status: 200, text: 'ok' })
        expect(health.cache).toContain('no-store')
        times.push(health.ms)
      }
      expect(Math.min(...times)).toBeLessThan(1_000)
      const alarms = await ask('/api/health/alarms')
      expect(alarms).toMatchObject({ status: 503, text: 'alarm' })
      expect(alarms.cache).toContain('no-store')
      expect(alarms.ms).toBeLessThan(6_000)
      // The kept failure ends, so that the next round asks the silent database
      if (mode === 'refuse') await sleep(30_100)
    }
    expect((await ask('/api/health/alarms', { method: 'POST' })).status).toBe(405)

    database.set('forward')
    await vi.waitFor(async () => {
      expect(await ask('/api/health/alarms')).toMatchObject({ status: 200, text: 'ok' })
    }, { timeout: 40_000, interval: 1_000 })
    expect(server.output()).toContain('The alarms cannot be read')
    expect(server.output()).toContain('The alarms can be read again')
    expect(server.output()).not.toMatch(/127\.0\.0\.1|alakademia_/)
  } finally {
    await server.stop()
    await database.stop()
  }
}, 120_000)

/** So that every page, action and route that needs the table fails */
const hide = (table: string) => execute(cluster.url('owner', DATABASE), `ALTER TABLE ${table} RENAME TO hidden_${table}`)

it('counts an error of a page, an action and a route once, wherever it happens, and sees a request without an address', async () => {
  const server = await startBuiltServer({ DATABASE_URL: cluster.url('app', DATABASE) })
  const headers = { cookie: `session=${token}`, 'x-real-ip': '10.6.0.1' }
  const get = async (path: string, extra: Record<string, string> = {}) => {
    const response = await fetch(server.url + path, { headers: { ...headers, ...extra } })
    return { status: response.status, text: await response.text() }
  }
  const send = async (path: string, body: unknown, extra: Record<string, string>) => {
    const response = await fetch(server.url + path, {
      method: 'POST', headers: { ...headers, origin: server.url, ...extra }, body: JSON.stringify(body),
    })
    await response.text()
    return response.status
  }
  const manifest = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8'))
  const act = (name: string, argument: unknown) => {
    const [id] = Object.entries(manifest.node as Record<string, { exportedName: string }>).find(([, action]) => action.exportedName === name)!
    return send('/admin/dashboard', [argument], { 'next-action': id, 'content-type': 'text/plain;charset=UTF-8' })
  }
  const alarms = () => get('/api/health/alarms')

  try {
    // Nine errors, one of each kind. If one counts twice, there are ten
    await hide('lectures')
    expect((await get('/admin/dashboard')).status).toBe(200) // 1. One count on the page, which arrives later than the page
    for (const table of ['subjects', 'offerings', 'exams', 'book_files']) await hide(table)
    expect((await get('/admin/subjects')).status).toBe(500) // 2. A page
    await get('/admin/subjects', { RSC: '1' }) // 3. A click on its link
    await act('offeringChoicesAction', randomUUID()) // 4. An action that throws: it does not catch the error of the database
    await act('createSubjectAction', { name: 'فقه' }) // 5. An action that catches it
    expect((await get(`/api/ready-results/marks?exam=${randomUUID()}`)).status).toBe(500) // 6. A route that throws
    const grades = { percentage: '20', grades: [{ id: randomUUID(), value: '5', seen: [null] }] }
    expect(await send(`/api/offerings/${randomUUID()}/activities`, grades, { 'content-type': 'application/json' })).toBe(500) // 7. A route that catches it
    expect((await get(`/api/books/files/${randomUUID()}/download`)).status).toBe(200) // 8. The route of the Pages Router. It leads to a page with the problem
    await get('/admin/subjects') // 9
    expect(await alarms()).toEqual({ status: 200, text: 'ok' })

    await get('/admin/subjects') // 10. If one of them did not count, there are only nine
    await fetch(`${server.url}/login`) // No address
    await sleep(30_100) // The kept answer
    expect(await alarms()).toEqual({ status: 503, text: 'alarm' })
    const changes = server.output().split('\n').filter((line) => line.startsWith('Alarm '))
    expect(changes).toEqual(['Alarm started: errors', 'Alarm started: configuration'])

    for (const secret of [token, ADMIN.phoneNumber, ADMIN.idNumber, computeIdNumberHmac(ADMIN.idNumber), 'مدير', '10.6.0.1', '127.0.0.1', 'alakademia_']) {
      expect(server.output()).not.toContain(secret)
    }
  } finally {
    await server.stop()
  }
}, 90_000)

it('raises the alarm when the site has the address of the owner, without writing it', async () => {
  const OWNER_DATABASE_URL = cluster.url('owner', DATABASE)
  const server = await startBuiltServer({ DATABASE_URL: cluster.url('app', DATABASE), OWNER_DATABASE_URL })
  try {
    expect((await fetch(`${server.url}/api/health/alarms`, { headers: { 'x-real-ip': '10.6.0.2' } })).status).toBe(503)
    expect(server.output()).toContain('Configuration error: the site has OWNER_DATABASE_URL')
    expect(server.output()).toContain('Alarm started: configuration')
    expect(server.output()).not.toContain('Alarm started: errors')
    const { password, port } = new URL(OWNER_DATABASE_URL)
    for (const secret of [password, `:${port}`, 'alakademia_owner']) expect(server.output()).not.toContain(secret)
  } finally {
    await server.stop()
  }
})
