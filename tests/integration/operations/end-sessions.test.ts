import { beforeEach, describe, expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { createSession, validateSession } from '@/lib/auth'
import { loginWithNumbers } from '@/lib/auth/login-user'
import { db } from '@/lib/db'
import { readDatabaseName } from '@/lib/db/queries/operations'
import { endSessions } from '@/lib/operations/end-sessions'
import { at, attempt, answersOf, begin, openPage, student } from '../exam-taking/world'
import { published, school } from '../exams/world'
import { findSecrets } from '../setup/no-secrets'
import { ownerDb } from '../setup/owner-db'
import { createUser, idNumbers, newPerson } from '../setup/people'
import { waitingForLocks } from '../setup/locks'
import { runScript } from '../setup/run-script'

const ROLES = ['ADMIN', 'TEACHER', 'STUDENT'] as const
let tokens: Record<Role, string>

async function newSession(role: Role): Promise<string> {
  const { id } = await createUser(newPerson(), { role })
  return (await db.$transaction((tx) => createSession(tx, id, null, false))).token
}
beforeEach(async () => {
  await db.session.deleteMany()
  tokens = { ADMIN: await newSession('ADMIN'), TEACHER: await newSession('TEACHER'), STUDENT: await newSession('STUDENT') }
})

const whoIsIn = async () => {
  const users = await Promise.all(ROLES.map((role) => validateSession(tokens[role])))
  return ROLES.filter((_, i) => users[i])
}
const entries = () => db.auditLog.findMany({ where: { action: 'all_sessions_ended' }, orderBy: { createdAt: 'asc' } })

async function run({ args = [], answer, env }: { args?: string[]; answer?: string; env?: Record<string, string> } = {}) {
  const result = await runScript('end-sessions', { args, env, input: `${answer ?? (await readDatabaseName(db))}\n` })
  const output = result.stdout + result.stderr
  expect(findSecrets(output, { idNumbers })).toEqual([])
  expect(output).not.toMatch(/postgres(ql)?:|05\d{8}/)
  return { ...result, output }
}

describe('npm run end-sessions', () => {
  it('ends all sessions, with one entry', async () => {
    const before = (await entries()).length
    expect(await run()).toMatchObject({ status: 0, stdout: '3 sessions are ended.\n' })
    expect(await whoIsIn()).toEqual([])
    const all = await entries()
    expect(all).toHaveLength(before + 1)
    expect(all.at(-1)).toMatchObject({ userId: null, ipAddress: null, details: { role: null, count: 3 } })
  })

  it.each(ROLES)('ends only the sessions of the role %s', async (role) => {
    expect(await run({ args: [`--role=${role}`] })).toMatchObject({ status: 0, stdout: '1 sessions are ended.\n' })
    expect(await whoIsIn()).toEqual(ROLES.filter((other) => other !== role))
    expect((await entries()).at(-1)).toMatchObject({ details: { role, count: 1 } })
  })

  it.each([
    ['a wrong role', { args: ['--role=HEAD'] }, 'Usage:'],
    ['a role in small letters', { args: ['--role=student'] }, 'Usage:'],
    ['an empty role', { args: ['--role='] }, 'Usage:'],
    ['a role without its option', { args: ['STUDENT'] }, 'Usage:'],
    ['another option', { args: ['--all'] }, 'Usage:'],
    // `npm run end-sessions --role=STUDENT`: npm keeps the option and gives it only like this
    ['a role that npm kept for itself', { env: { npm_config_role: 'STUDENT' } }, 'Usage:'],
    ['another database name', { answer: 'alakademia' }, 'This is not the name of the database'],
    ['no database name', { answer: '' }, 'This is not the name of the database'],
  ])('changes nothing with %s', async (_case, given, reason) => {
    const before = (await entries()).length
    const { status, output } = await run(given)
    expect(output).toContain(reason)
    expect(output).not.toMatch(/HEAD/)
    expect(status).toBe(1)
    expect(await whoIsIn()).toEqual([...ROLES])
    expect(await entries()).toHaveLength(before)
  })

  it('ends nothing when the audit entry cannot be saved', async () => {
    await ownerDb.$executeRaw`ALTER TABLE audit_logs ADD CONSTRAINT no_entry CHECK (action <> 'all_sessions_ended') NOT VALID`
    try {
      expect((await run()).status).toBe(1)
    } finally {
      await ownerDb.$executeRaw`ALTER TABLE audit_logs DROP CONSTRAINT no_entry`
    }
    expect(await whoIsIn()).toEqual([...ROLES])
  })

  it('also ends the session of a login that is not saved yet, and lets the next one in', async () => {
    const person = newPerson()
    const { id } = await createUser(person)
    let token = ''
    let ended: Promise<number> | undefined
    await db.$transaction(async (tx) => {
      token = (await createSession(tx, id, null, false)).token
      ended = endSessions()
      await waitingForLocks(1)
      // Everybody else goes on reading pages during the wait
      expect(await whoIsIn()).toEqual([...ROLES])
    })
    expect(await ended).toBe(4)
    expect(await validateSession(token)).toBeNull()
    expect(await loginWithNumbers({ ...person, rememberMe: false })).toMatchObject({ success: true })
  })

  it('lets a student continue a running exam after the new login', async () => {
    const s = await school(1)
    await published(s)
    const [id] = s.students
    const { attemptId, page } = await begin(id, s.midterm, at('09:00'))
    await page.save(student(id, at('09:05')), [page.choice(page.ids[0], 2)])
    const before = await attempt(attemptId)

    await endSessions('STUDENT')
    const again = await openPage(student(id, at('09:10')), attemptId)
    await again.save(student(id, at('09:11')), [again.choice(again.ids[1], 3)])
    expect(await answersOf(attemptId)).toEqual({ [page.ids[0]]: 2, [page.ids[1]]: 3 })
    expect((await attempt(attemptId)).endsAt).toEqual(before.endsAt)
  })
})
