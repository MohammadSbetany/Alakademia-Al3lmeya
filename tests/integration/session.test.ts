import { createHash } from 'node:crypto'
import { clearCookies, setCookieHeader } from './setup/next-mocks'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  deleteUserSessions,
  readSessionCookie,
  setSessionCookie,
  validateSession,
} from '@/lib/auth'
import { db } from '@/lib/db'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
let count = 0

function createUser(role: Role = 'STUDENT') {
  count += 1
  return db.user.create({
    data: {
      fullName: 'مستخدم تجريبي',
      phoneNumber: '0599000000',
      idNumberHmac: `hmac-${count}`,
      idNumberLast4: '0000',
      role,
    },
  })
}

const logIn = (userId: string, rememberMe = false, ipAddress: string | null = '10.0.0.1') =>
  db.$transaction((tx) => createSession(tx, userId, ipAddress, rememberMe))

// Only the date is replaced: timers and the database keep running normally
function setTime(time: number) {
  vi.useFakeTimers({ toFake: ['Date'], now: time })
}

beforeEach(clearCookies)

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('a new session', () => {
  it('is saved with the IP address and only the hash of the token', async () => {
    const user = await createUser('TEACHER')
    const { token, expiresAt } = await logIn(user.id, true, '2001:db8::7')
    expect(token).toMatch(/^[0-9a-f]{64}$/)

    const saved = await db.session.findUniqueOrThrow({ where: { userId: user.id } })
    expect(saved).toMatchObject({
      tokenHash: createHash('sha256').update(token).digest('hex'),
      ipAddress: '2001:db8::7',
      rememberMe: true,
      expiresAt,
    })
    expect(JSON.stringify(saved)).not.toContain(token)
  })

  it('gives pages only the id, name and role of the user', async () => {
    const user = await createUser('TEACHER')
    const { token } = await logIn(user.id, false, null)
    expect(await validateSession(token)).toEqual({ id: user.id, fullName: user.fullName, role: 'TEACHER' })
  })

  it('has a different token each time', async () => {
    const { id } = await createUser()
    const tokens = []
    for (let i = 0; i < 5; i++) tokens.push((await logIn(id)).token)
    expect(new Set(tokens).size).toBe(5)
  })

  it('is not saved when the login transaction fails', async () => {
    const { id } = await createUser()
    const old = await logIn(id)
    let token = ''
    const login = db.$transaction(async (tx) => {
      token = (await createSession(tx, id, null, false)).token
      throw new Error('the account was deactivated')
    })
    await expect(login).rejects.toThrow('the account was deactivated')
    expect(await validateSession(token)).toBeNull()
    expect(await validateSession(old.token)).not.toBeNull()
  })
})

describe('the end of a session', () => {
  it.each([
    ['24 hours', false, DAY],
    ['30 days with remember me', true, 30 * DAY],
  ])('is after exactly %s, also when it is used', async (_case, rememberMe, length) => {
    const { id } = await createUser()
    const start = Date.now()
    setTime(start)
    const { token, expiresAt } = await logIn(id, rememberMe)
    expect(expiresAt).toEqual(new Date(start + length))

    for (const time of [start + HOUR, start + length / 2, start + length - 1]) {
      setTime(time)
      expect(await validateSession(token)).not.toBeNull()
    }
    expect((await db.session.findUnique({ where: { userId: id } }))?.expiresAt).toEqual(expiresAt)
    setTime(start + length)
    expect(await validateSession(token)).toBeNull()
  })
})

describe('one session for each user', () => {
  it('replaces every part of the old session', async () => {
    const [user, other] = [await createUser(), await createUser()]
    const start = Date.now()
    setTime(start)
    const old = await logIn(user.id, true, '10.0.0.1')
    const others = await logIn(other.id)
    setTime(start + HOUR)
    const next = await logIn(user.id, false, null)

    expect(await validateSession(old.token)).toBeNull()
    expect(await validateSession(next.token)).not.toBeNull()
    expect(await validateSession(others.token)).not.toBeNull()
    expect(await db.session.findMany({ where: { userId: user.id } })).toMatchObject([
      {
        ipAddress: null,
        rememberMe: false,
        createdAt: new Date(start + HOUR),
        expiresAt: new Date(start + HOUR + DAY),
      },
    ])
  })

  it('is kept when many logins arrive in parallel, and none of them fails', async () => {
    const { id } = await createUser()
    const logins = await Promise.all(Array.from({ length: 30 }, () => logIn(id)))
    const users = await Promise.all(logins.map(({ token }) => validateSession(token)))
    expect(users.filter((user) => user !== null)).toHaveLength(1)
    expect(await db.session.count({ where: { userId: id } })).toBe(1)
  })
})

describe('a session is refused', () => {
  it.each(['', 'x', '0'.repeat(64), 'ا'.repeat(10_000), "' OR 1=1 --"])('for an unknown token (%#)', async (token) => {
    expect(await validateSession(token)).toBeNull()
  })

  it('for the hash from the database', async () => {
    const { id } = await createUser()
    await logIn(id)
    const { tokenHash } = await db.session.findUniqueOrThrow({ where: { userId: id } })
    expect(await validateSession(tokenHash)).toBeNull()
  })

  it('for a deactivated user, also while the session is still saved', async () => {
    const { id } = await createUser()
    const { token } = await logIn(id)
    await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
    expect(await db.session.count({ where: { userId: id } })).toBe(1)
    expect(await validateSession(token)).toBeNull()
  })

  it('after it is deleted, and other users keep theirs', async () => {
    const users = [await createUser(), await createUser(), await createUser()]
    const [first, second, third] = await Promise.all(users.map(({ id }) => logIn(id)))
    await deleteSession(first.token)
    await deleteSession(first.token) // a second logout is not an error
    await db.$transaction((tx) => deleteUserSessions(tx, users[1].id))
    expect(await validateSession(first.token)).toBeNull()
    expect(await validateSession(second.token)).toBeNull()
    expect(await validateSession(third.token)).not.toBeNull()
  })
})

describe('the session cookie', () => {
  it.each([
    ['24 hours', false, 86_400],
    ['30 days', true, 2_592_000],
  ])('is HTTP-only and SameSite=Lax for %s', async (_case, rememberMe, seconds) => {
    await setSessionCookie('the-token', rememberMe)
    const [value, ...attributes] = setCookieHeader()!.split('; ')
    expect(value).toBe('session=the-token')
    expect(attributes).toEqual(expect.arrayContaining(['HttpOnly', 'SameSite=lax', 'Path=/', `Max-Age=${seconds}`]))
    expect(await readSessionCookie()).toBe('the-token')
  })

  it.each([
    ['production', true],
    ['development', false],
  ])('in %s has Secure: %s', async (mode, secure) => {
    vi.stubEnv('NODE_ENV', mode)
    await setSessionCookie('the-token', false)
    expect(setCookieHeader()!.split('; ').includes('Secure')).toBe(secure)
  })

  it('is empty before the login and after it is cleared', async () => {
    expect(await readSessionCookie()).toBeUndefined()
    await setSessionCookie('the-token', false)
    await clearSessionCookie()
    expect(setCookieHeader()).toMatch(/^session=; .*Expires=Thu, 01 Jan 1970/)
    expect(await readSessionCookie()).toBeFalsy()
  })
})
