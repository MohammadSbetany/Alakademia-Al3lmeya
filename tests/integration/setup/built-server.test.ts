import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { expect, it } from 'vitest'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { fetchMany } from './built-server'
import { createUser, newPerson } from './people'

const loggedIn = async (cookie: string) => {
  const tokenHash = createHash('sha256').update(cookie.replace('session=', '')).digest('hex')
  return (await db.session.count({ where: { tokenHash } })) === 1
}

it('fetchMany() logs in again only when every page has come completely', async () => {
  // Like a page that streams: the head at once, and the rest after the login was checked once more
  const server = createServer(async (request, response) => {
    response.write('start ')
    await wait(300)
    response.end((await loggedIn(request.headers.cookie!)) ? 'end' : 'login')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const { id } = await createUser(newPerson())
    const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
    const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    // More than fetchMany() sends with one login
    const bodies = await Promise.all(Array.from({ length: 60 }, async () => (await fetchMany(address, `session=${token}`)).text()))
    expect(new Set(bodies)).toEqual(new Set(['start end']))
    expect(await loggedIn(`session=${token}`)).toBe(false)
  } finally {
    server.close()
  }
})
