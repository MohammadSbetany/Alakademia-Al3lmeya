import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { loginUser, logoutUser } from '@/app/actions/auth'
import LoginPage from '@/app/login/page'
import type { Role } from '@/generated/prisma/client'
import { currentLogin, dashboardPath, requireAuth, setSessionCookie } from '@/lib/auth'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { comeFrom, createUser, formData, newPerson } from '../setup/people'

const ROLES: Role[] = ['ADMIN', 'TEACHER', 'STUDENT']
const ID = randomUUID()
const EXAM = `/exams/${ID}`

/** Opens an address of the login page */
const open = (address: string) => {
  const query: Record<string, string | string[]> = {}
  const { searchParams } = new URL(address, 'http://localhost')
  for (const name of searchParams.keys()) {
    const values = searchParams.getAll(name)
    query[name] = values.length > 1 ? values : values[0]
  }
  return LoginPage({ searchParams: Promise.resolve(query) })
}

/** The hidden field with which the page sends the exam to the login */
const fieldOf = async (address: string) =>
  renderToStaticMarkup(await open(address)).match(/<input type="hidden" name="exam" value="([^"]*)"/)?.[1]

const NOT_AN_EXAM = [
  'https://example.org',
  `https://example.org/exams/${ID}`,
  `//example.org/${ID}`,
  `/\\example.org`,
  '%2F%2Fexample.org',
  '/admin/accounts',
  `${ID}/../../admin/accounts`,
  'x',
  '',
]

beforeEach(clearCookies)

describe('a login that started at an exam', () => {
  it.each(ROLES)('returns the %s to the exam, also after a wrong try', async (role) => {
    const person = newPerson()
    await createUser(person, { role })
    comeFrom(person.ipAddress)
    const address = (await redirectOf(() => requireAuth(ID)))!
    expect(address).toBe(`/login?exam=${ID}`)
    const exam = (await fieldOf(address))!
    expect(exam).toBe(ID)

    const numbers = { phoneNumber: person.phoneNumber, idNumber: person.idNumber }
    const wrong = formData({ ...numbers, idNumber: newPerson().idNumber, exam })
    expect(await loginUser(null, wrong)).toEqual({ success: false, error: 'auth.invalidCredentials' })
    expect(await redirectOf(() => loginUser(null, formData({ ...numbers, exam })))).toBe(EXAM)
    // The session is a normal one
    expect((await requireAuth(ID)).user.role).toBe(role)
  })

  it('keeps the exam when the session has expired', async () => {
    await setSessionCookie('0'.repeat(64), false)
    const address = (await redirectOf(() => requireAuth(ID)))!
    expect(address).toBe(`/login?expired=1&exam=${ID}`)
    expect(await fieldOf(address)).toBe(ID)
  })

  it.each(NOT_AN_EXAM)('ignores the value %j and opens the dashboard', async (exam) => {
    expect(await fieldOf(`/login?exam=${encodeURIComponent(exam)}`)).toBeUndefined()
    const person = newPerson()
    await createUser(person, { role: 'STUDENT' })
    comeFrom(person.ipAddress)
    const form = formData({ phoneNumber: person.phoneNumber, idNumber: person.idNumber, exam })
    expect(await redirectOf(() => loginUser(null, form))).toBe(dashboardPath('STUDENT'))
  })

  it('ignores two values in the address', async () => {
    expect(await fieldOf(`/login?exam=${ID}&exam=${ID}`)).toBeUndefined()
  })
})

describe('the login page for a person who is logged in', () => {
  it.each(ROLES)('sends the %s to the exam only for a real ID', async (role) => {
    await logInAs(role)
    expect(await redirectOf(() => open(`/login?exam=${ID}`))).toBe(EXAM)
    expect(await redirectOf(() => open('/login?exam=//example.org'))).toBe(dashboardPath(role))
    expect(await redirectOf(() => open(`/login?exam=${ID}&exam=${ID}`))).toBe(dashboardPath(role))
  })
})

it('a logout forgets the exam', async () => {
  await logInAs('STUDENT')
  expect(await redirectOf(logoutUser)).toBe('/login')
})

it('currentLogin() gives only the end of the session', async () => {
  expect(await currentLogin()).toBeNull()
  const { id } = await logInAs('STUDENT')
  const { expiresAt } = await db.session.findUniqueOrThrow({ where: { userId: id } })
  expect(await currentLogin()).toEqual({ endsAt: expiresAt })
  await db.session.update({ where: { userId: id }, data: { expiresAt: new Date(0) } })
  expect(await currentLogin()).toBeNull()
})
