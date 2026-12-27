import { redirectOf } from './setup/next-mocks'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import { dashboardPath } from '@/lib/auth'
import { myBooks } from '@/lib/books'
import { db } from '@/lib/db'
import { createLocalStorage } from '@/lib/storage/local'
import { ownerDb } from './setup/owner-db'
import { comeFrom, formData } from './setup/people'
import { runScript } from './setup/run-script'

const PRODUCTION_ERROR = 'Development seed cannot run in production\n'

// The sample book goes into its own folder, not into .storage of the project
let folder: string
beforeAll(async () => void (folder = await mkdtemp(join(tmpdir(), 'seed-dev-'))))
afterAll(() => rm(folder, { recursive: true, force: true }))

const seed = (env: Record<string, string | undefined> = {}) =>
  runScript('seed:dev', { env: { STORAGE_LOCAL_DIR: folder, ...env } })
const users = () => db.user.findMany({ orderBy: { phoneNumber: 'asc' } })

// Each run is a new process that also publishes a book, so a busy computer needs more than 5 s
describe('the development seed', { timeout: 60_000 }, () => {
  it('refuses production with the exact error, before it looks at the database', async () => {
    for (const env of [{}, { DATABASE_URL: undefined, HMAC_SECRET: undefined }]) {
      expect(await seed({ ...env, NODE_ENV: 'production' })).toEqual({
        status: 1,
        stdout: '',
        stderr: PRODUCTION_ERROR,
      })
    }
    expect(await db.user.count()).toBe(0)
  })

  it.each([
    'postgresql://user:secret-pass@db.example.com:5432/alakademia',
    'postgresql://user:secret-pass@localhost:5432/alakademia_test?host=db.example.com',
  ])('refuses a database on another computer (%#)', async (url) => {
    const result = await seed({ DATABASE_URL: url })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('only on a database of this computer')
    expect(result.stderr).not.toContain('secret-pass')
  })

  it.each(['alakademia', 'alakademia_prod', 'alakademia_dev_copy'])(
    'refuses the local database %s, which could be a real one',
    async (name) => {
      const result = await seed({ DATABASE_URL: `postgresql://user:secret-pass@localhost:5432/${name}` })
      expect(result).toMatchObject({ status: 1, stdout: '' })
      expect(result.stderr).toContain('only on alakademia_dev')
      expect(result.stderr).not.toContain('secret-pass')
    }
  )

  it('creates one admin, two teachers and three students, and more students behind them', async () => {
    const result = await seed()
    expect(result).toMatchObject({ status: 0, stderr: '' })

    const all = await users()
    expect(all.slice(0, 6).map((user) => user.role)).toEqual([
      'ADMIN',
      'TEACHER',
      'TEACHER',
      'STUDENT',
      'STUDENT',
      'STUDENT',
    ])
    expect(all.slice(6).map((user) => user.role)).toEqual(Array(12).fill('STUDENT'))
    for (const user of all) expect(user.deactivatedAt).toBeNull()
    for (const user of all.slice(0, 6)) expect(result.stdout).toContain(user.phoneNumber)
    // Nothing was left out
    expect(result.stdout).not.toContain('Left out')
  })

  it('lets all six log in with the phone and ID number that it prints', async () => {
    const { stdout } = await seed()
    const printed = [...stdout.matchAll(/(ADMIN|TEACHER|STUDENT)\s+phone (\d+)\s+ID (\d+)/g)]
    expect(printed).toHaveLength(6)

    comeFrom('10.0.0.1')
    for (const [, role, phoneNumber, idNumber] of printed) {
      const form = formData({ phoneNumber, idNumber })
      const path = await redirectOf(() => loginUser(null, form))
      expect(path).toBe(dashboardPath(role as 'ADMIN' | 'TEACHER' | 'STUDENT'))
    }
    expect(await db.session.count()).toBe(6)
  })

  it('changes and duplicates nothing when it runs again', async () => {
    const { id } = (await users())[1]
    await db.user.update({ where: { id }, data: { fullName: 'اسم جديد', deactivatedAt: new Date() } })
    const before = await users()
    expect(await seed()).toMatchObject({ status: 0, stderr: '' })
    expect(await users()).toEqual(before)
  })

  it('adds only the accounts that are missing', async () => {
    // The student without a class. The others have a history, which nobody can delete
    const all = await users()
    const newcomer = all.find((user) => user.fullName === 'طالب تجريبي بلا صف')!
    await ownerDb.user.delete({ where: { id: newcomer.id } })
    expect(await seed()).toMatchObject({ status: 0 })
    const again = await users()
    const others = (list: typeof all) => list.filter((user) => user.phoneNumber !== newcomer.phoneNumber)
    expect(others(again)).toEqual(others(all))
    expect(again).toContainEqual(expect.objectContaining({ phoneNumber: newcomer.phoneNumber, fullName: newcomer.fullName }))
  })

  it('gives the first teacher a subject with a book of 12 pages and one without a book', async () => {
    const teacher = (await users())[1]
    const books = await myBooks({ id: teacher.id, role: 'TEACHER' })
    expect(books).toEqual([
      expect.objectContaining({ subject: 'التفسير (تجريبي)', state: 'missing' }),
      expect.objectContaining({ subject: 'الفقه (تجريبي)', state: 'ready', pageCount: 12 }),
    ])
    const file = await db.bookFile.findFirstOrThrow()
    expect(await createLocalStorage(folder).size(`books/${file.id}/original.pdf`)).toBe(Number(file.sizeBytes))
  })

  it('adds no year, subject, class, assignment or book when it runs again', async () => {
    const counts = () =>
      Promise.all([
        db.academicYear.count(), db.subject.count(), db.class.count(), db.offering.count(),
        db.classSubject.count(), db.teacherAssignment.count(), db.bookEdition.count(), db.bookFile.count(),
        db.bookUpload.count(), db.auditLog.count(),
      ])
    const before = await counts()
    expect(before.slice(0, 9)).toEqual([2, 6, 6, 11, 13, 10, 1, 1, 0])
    expect(await seed()).toMatchObject({ status: 0, stderr: '' })
    expect(await counts()).toEqual(before)
  })
})
