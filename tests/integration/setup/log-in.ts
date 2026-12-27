import { expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { createSession, setSessionCookie } from '@/lib/auth'
import { db } from '@/lib/db'
import { clearCookies, redirectOf } from './next-mocks'
import { comeFrom, createUser, newPerson } from './people'

/** The next requests come from the browser of this user */
export async function logIn(userId: string): Promise<void> {
  const { token } = await db.$transaction((tx) => createSession(tx, userId, null, false))
  await setSessionCookie(token, false)
}

/** Creates a user and logs in as them. Their IP address finds their audit entries. */
export async function logInAs(role: Role) {
  const person = newPerson()
  const user = await createUser(person, { role })
  await logIn(user.id)
  comeFrom(person.ipAddress)
  return { ...user, ipAddress: person.ipAddress }
}

/** Tests that a page or an action refuses everyone except active admins, before it does anything */
export function itIsOnlyForAdmins(run: () => unknown, expectNothingChanged: () => Promise<void> = async () => {}) {
  it.each(['TEACHER', 'STUDENT'] as const)('refuses a %s', async (role) => {
    await logInAs(role)
    expect(await redirectOf(run)).toBe('/403')
    await expectNothingChanged()
  })

  it('refuses a visitor', async () => {
    clearCookies()
    expect(await redirectOf(run)).toBe('/login')
    await expectNothingChanged()
  })

  it('refuses a deactivated admin whose session was not deleted', async () => {
    const { id } = await logInAs('ADMIN')
    await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
    expect(await redirectOf(run)).toBe('/login?expired=1')
    await expectNothingChanged()
  })
}
