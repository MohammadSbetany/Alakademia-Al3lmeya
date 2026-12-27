import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { runChange, type Outcome } from '@/lib/academics/change'
import { deactivateAccount, editAccount, reactivateAccount } from '@/lib/accounts'
import { recordAuditLog } from '@/lib/audit'
import { createSession, loginWithNumbers } from '@/lib/auth'
import { db } from '@/lib/db'
import type { Role } from '@/generated/prisma/client'
import { cancelExam, restoreExam, updateExam } from '@/lib/exams'
import { startAttempt } from '@/lib/exams/attempts'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { createPractice } from '@/lib/practice'
import { NOVEMBER, as, published, school, T } from './exams/world'
import { waitingForLocks } from './setup/locks'
import { createUser, newPerson } from './setup/people'

// PostgreSQL lets a new share lock pass a waiting stronger lock on the same row. Without a queue, requests of one user
// that overlap would therefore stop every deactivation, new ID number and login of this user for as long as they come.

type User = { id: string; role: Role }
const DONE = { success: true as const, data: null }
let admin: { id: string; ipAddress: null }

beforeAll(async () => {
  admin = { id: (await createUser(newPerson(), { role: 'ADMIN' })).id, ipAddress: null }
})

async function online(role: Role) {
  const person = newPerson()
  const { id } = await createUser(person, { role })
  await db.$transaction((tx) => createSession(tx, id, null, false))
  return { person, id, role }
}

/** A change that this user makes, with the session of the browser */
const request = ({ id, role }: User, work: () => Promise<void> | void): Promise<Outcome<null>> =>
  runChange(
    { actor: { id, role, fromSession: true }, ipAddress: null, clock: () => new Date() },
    async () => (await work(), DONE),
    null
  )

/** One request is running, then `change` starts, then the next request arrives. Which of the two is first? */
async function between(user: User, change: () => Promise<unknown>) {
  const order: string[] = []
  const inside = Promise.withResolvers<void>()
  const free = Promise.withResolvers<void>()
  const running = request(user, () => (inside.resolve(), free.promise))
  await inside.promise
  const changed = change().then((answer) => (order.push('change'), answer))
  let next: Promise<Outcome<null>>
  try {
    await waitingForLocks(1)
    next = request(user, () => void order.push('request'))
    await Promise.race([next, waitingForLocks(2)])
  } finally {
    free.resolve()
  }
  expect(await running).toEqual(DONE)
  return { answer: await changed, next: await next, order }
}

describe('a request that arrives later does not pass', () => {
  it.each(['STUDENT', 'TEACHER', 'ADMIN'] as const)('the deactivation of a %s', async (role) => {
    const user = await online(role)
    const { answer, next, order } = await between(user, () => deactivateAccount(admin, user.id))
    expect(answer).toEqual(DONE)
    expect(order).toEqual(['change'])
    expect(next).toEqual({ success: false, error: 'auth.actionForbidden' })
  })

  it('a new ID number', async () => {
    const user = await online('STUDENT')
    const { phoneNumber } = user.person
    const input = { id: user.id, fullName: 'مستخدم تجريبي', phoneNumber, idNumber: newPerson().idNumber }
    const { answer, next, order } = await between(user, () => editAccount(admin, input))
    expect(answer).toEqual(DONE)
    expect(order).toEqual(['change'])
    expect(next).toEqual({ success: false, error: 'auth.sessionExpired' })
  })

  it('a login', async () => {
    const user = await online('STUDENT')
    const { answer, order } = await between(user, () => loginWithNumbers({ ...user.person, rememberMe: false }))
    expect(answer).toMatchObject({ success: true })
    expect(order).toEqual(['change', 'request'])
  })

  it('the deactivation of somebody else, when an admin sends the requests', async () => {
    const [other, student] = [await online('ADMIN'), await online('STUDENT')]
    const { answer, order } = await between(other, () => deactivateAccount(admin, student.id))
    expect(answer).toEqual(DONE)
    expect(order).toEqual(['change', 'request'])
  })
})

/** Every kind of lock in §6.1 of the design of academic-structure, for the same people and the same exam */
it('has no deadlock beside exams, practice exams and the academic structure', async () => {
  const deadlocks = async () => {
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`
      SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
    return n
  }
  const s = await school(3)
  await published(s, 3)
  const [a, b] = s.students
  const other = { id: (await online('ADMIN')).id, ipAddress: null }
  const now = T('11-10T09:10')
  const [boss, teacher] = [as(s.admin, 'ADMIN', now), as(s.teacher, 'TEACHER', now)]
  const settings = { ...NOVEMBER, name: null, shuffleQuestions: false, shuffleOptions: false }
  const before = await deadlocks()

  for (let round = 0; round < 15; round++) {
    const person = newPerson()
    const edit = (id: string) => ({ id, fullName: 'مستخدم تجريبي', phoneNumber: person.phoneNumber, idNumber: newPerson().idNumber })
    const examId = s.midterm
    await Promise.all([
      deactivateAccount(other, a),
      reactivateAccount({ id: s.admin, ipAddress: null }, a),
      editAccount(other, { ...edit(b), idNumber: person.idNumber }),
      editAccount(other, edit(s.admin)),
      editAccount({ id: s.admin, ipAddress: null }, edit(other.id)),
      loginWithNumbers({ ...person, rememberMe: false }),
      ...[a, b].flatMap((id) => [
        startAttempt(as(id, 'STUDENT', now), { examId, arrivedAt: now, intro: [] }),
        requestMakeup(as(id, 'STUDENT', now), { examId, reason: 'مرض' }),
        createPractice(as(id, 'STUDENT', now), 50, { id: randomUUID(), subjectId: s.subjectId, count: 5, ends: null }),
      ]),
      updateExam(teacher, { examId, seen: settings, wanted: { ...settings, durationMinutes: 70 }, confirmed: [] }),
      (round % 2 ? restoreExam(boss, { examId, confirmed: [] }) : cancelExam(boss, { examId, confirmed: [] })),
      // A change of the structure that writes rows about both students, in both orders
      ...[[a, b], [b, a]].map((ids, i) => runChange(i ? boss : as(other.id, 'ADMIN', now), async ({ tx }) => {
        for (const id of ids) await recordAuditLog(tx, id, 'class_updated', {}, null)
        return DONE
      })),
    ])
  }
  // PostgreSQL adds its counters a moment later
  await new Promise((resolve) => setTimeout(resolve, 1100))
  expect(await deadlocks()).toBe(before)
}, 60_000)
