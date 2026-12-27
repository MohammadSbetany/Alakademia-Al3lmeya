import { clearCookies, redirectOf } from '../setup/next-mocks'
import { breakStorage, realStorage, withEachStorage } from './storages'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, HEAD } from '@/app/api/books/files/[fileId]/pages/[page]/route'
import { createSession, deleteUserSessions } from '@/lib/auth'
import { pageKey } from '@/lib/books'
import { db } from '@/lib/db'
import { StorageError } from '@/lib/storage'
import { createLocalStorage } from '@/lib/storage/local'
import { subject, year } from '../academics/world'
import { startBuiltServer } from '../setup/built-server'
import { logInAs } from '../setup/log-in'
import { logInAsStudentOf, logInAsTeacherOf, newBook, newEdition, newUpload, replaceFile } from './world'

let yearId: string
beforeAll(async () => {
  yearId = await year(2030)
})
beforeEach(clearCookies)

const params = (fileId: string, page: string) => ({ params: Promise.resolve({ fileId, page }) })
const request = new Request('https://academy.example/api')
const get = (fileId: string, page = '1') => GET(request, params(fileId, page))
const head = (fileId: string, page = '1') => HEAD(request, params(fileId, page))
const pageBytes = (page: number) => new Uint8Array(Buffer.from(`%PDF the file of page ${page}`))

withEachStorage(() => {
  const store = async (fileId: string) => {
    for (const page of [1, 2, 3]) await realStorage().put(pageKey(fileId, page), pageBytes(page))
  }
  /** The status and the reason, for GET and HEAD. The storage must not be asked */
  async function refusal(fileId: string, page?: string) {
    const open = vi.fn()
    breakStorage({ open })
    const [answer, check] = [await get(fileId, page), await head(fileId, page)]
    expect(open).not.toHaveBeenCalled()
    expect(check.status).toBe(answer.status)
    expect(answer.headers.get('cache-control')).toBe('private, no-store')
    return [answer.status, await answer.json()]
  }
  const FORBIDDEN = [403, { reason: 'forbidden' }]

  it('gives an admin, a teacher and a student the page', async () => {
    const edition = await newBook(yearId)
    await store(edition.fileId)
    for (const logIn of [() => logInAs('ADMIN'), () => logInAsTeacherOf(edition), () => logInAsStudentOf(edition)]) {
      await logIn()
      for (const page of [1, 3]) {
        const response = await get(edition.fileId, String(page))
        expect(response.status).toBe(200)
        expect(Object.fromEntries(response.headers)).toEqual({
          'content-type': 'application/pdf', 'content-length': String(pageBytes(page).length),
          'cache-control': 'private, no-store', 'x-accel-buffering': 'no',
        })
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(pageBytes(page))
      }
    }
  })

  it('knows an ID in capital letters', async () => {
    const edition = await newBook(yearId)
    await store(edition.fileId)
    await logInAsTeacherOf(edition)
    expect((await get(edition.fileId.toUpperCase())).status).toBe(200)
  })

  it('checks the access with HEAD, and does not open the storage', async () => {
    const edition = await newBook(yearId)
    await logInAsTeacherOf(edition)
    breakStorage({ open: () => Promise.reject(new Error('opened')) })
    const response = await head(edition.fileId)
    expect([response.status, response.body, response.headers.get('cache-control')]).toEqual([200, null, 'private, no-store'])
  })

  it('refuses a student of another class, and one whose class was a mistake, from the next request on', async () => {
    const [edition, other] = [await newBook(yearId), await newBook(yearId)]
    await store(edition.fileId)
    await logInAsStudentOf(other)
    expect(await refusal(edition.fileId)).toEqual(FORBIDDEN)
    const { id: studentId, membershipId } = await logInAsStudentOf(edition)
    expect(await refusal(other.fileId)).toEqual(FORBIDDEN)
    expect((await head(edition.fileId)).status).toBe(200)
    const { id: mistakeActionId } = await db.studentAction.create({ data: { studentId, createdAt: new Date() } })
    await db.classMembership.update({ where: { id: membershipId }, data: { mistakeActionId } })
    expect(await refusal(edition.fileId)).toEqual(FORBIDDEN)
  })

  it('refuses another teacher, a student, an unknown file and pages that do not exist', async () => {
    const edition = await newBook(yearId)
    await store(edition.fileId)
    await logInAsTeacherOf(await newBook(yearId))
    expect(await refusal(edition.fileId)).toEqual(FORBIDDEN)
    await logInAs('STUDENT')
    expect(await refusal(edition.fileId)).toEqual(FORBIDDEN)
    await logInAs('ADMIN')
    for (const id of [randomUUID(), 'x', '', '../../x']) expect(await refusal(id)).toEqual(FORBIDDEN)
    for (const page of ['0', '4', '-1', '1.5', '1e0', '01', ' 1', 'x', '', '../1', '99999999999']) {
      expect([page, await refusal(edition.fileId, page)]).toEqual([page, FORBIDDEN])
    }
  })

  it('sends a visitor, a deactivated user and a user after logout to the login page', async () => {
    const edition = await newBook(yearId)
    breakStorage({ open: () => Promise.reject(new Error('opened')) })
    const both = async () => [await redirectOf(() => get(edition.fileId)), await redirectOf(() => head(edition.fileId))]
    expect(await both()).toEqual(['/login', '/login'])
    const { id } = await logInAsTeacherOf(edition)
    expect((await head(edition.fileId)).status).toBe(200)
    await db.$transaction((tx) => deleteUserSessions(tx, id))
    expect(await both()).toEqual(['/login?expired=1', '/login?expired=1'])
    const former = await logInAsTeacherOf(edition)
    await db.user.update({ where: { id: former.id }, data: { deactivatedAt: new Date() } })
    expect(await both()).toEqual(['/login?expired=1', '/login?expired=1'])
  })

  it('tells the readers of the book that it is hidden or has a new file. Admin still sees both', async () => {
    const hidden = await newBook(yearId, { hiddenAt: new Date() })
    for (const logIn of [logInAsTeacherOf, logInAsStudentOf]) {
      await logIn(hidden)
      expect(await refusal(hidden.fileId)).toEqual([403, { reason: 'hidden' }])
    }
    const replaced = await newBook(yearId)
    const newId = await replaceFile(replaced.id)
    for (const logIn of [logInAsTeacherOf, logInAsStudentOf]) {
      await logIn(replaced)
      expect(await refusal(replaced.fileId)).toEqual([409, { reason: 'updated' }])
      expect((await head(newId)).status).toBe(200)
    }
    await logInAs('ADMIN')
    for (const { fileId } of [hidden, replaced]) expect((await head(fileId)).status).toBe(200)
  })

  it('shows a checked upload only to admin', async () => {
    const { id } = await newUpload(await subject('فقه'), { pageCount: 2, pagesReady: 2, contentHash: 'x' })
    for (const logIn of [logInAsTeacherOf, logInAsStudentOf]) {
      await logIn(await newBook(yearId))
      expect(await refusal(id)).toEqual(FORBIDDEN)
    }
    await logInAs('ADMIN')
    expect((await head(id, '2')).status).toBe(200)
  })

  it('answers 503 while the storage is off, and logs only the file and the page', async () => {
    const edition = await newBook(yearId)
    const teacher = await logInAsTeacherOf(edition)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    breakStorage({ open: () => Promise.reject(new StorageError('DOWN')) })
    const response = await get(edition.fileId, '2')
    expect([response.status, await response.json()]).toEqual([503, { reason: 'storage' }])
    const logged = log.mock.calls.join('\n')
    log.mockRestore()
    expect(logged).toContain(`Book storage, file ${edition.fileId}, page 2 StorageError DOWN`)
    for (const secret of [pageKey(edition.fileId, 2), 'book.pdf', teacher.id]) expect(logged).not.toContain(secret)
  })
})

describe('on the built site', () => {
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  beforeAll(async () => void (server = await startBuiltServer()), 30_000)
  afterAll(() => server?.stop())

  it('gives the page only with the session', async () => {
    const { fileId } = await newEdition(await subject('حديث'))
    await createLocalStorage(process.env.STORAGE_LOCAL_DIR!).put(pageKey(fileId, 1), pageBytes(1))
    const { id } = await logInAs('ADMIN')
    const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
    const address = `${server.url}/api/books/files/${fileId}/pages/1`
    const ask = (method: string, cookie = `session=${token}`) => fetch(address, { method, redirect: 'manual', headers: { cookie } })

    const response = await ask('GET')
    expect([response.status, new Uint8Array(await response.arrayBuffer())]).toEqual([200, pageBytes(1)])
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    const check = await ask('HEAD')
    expect([check.status, check.headers.get('cache-control')]).toEqual([200, 'private, no-store'])

    const answers = async () => {
      const both = [await ask('GET', ''), await ask('GET')]
      return Promise.all(both.map(async (r) => [r.status, r.headers.get('location'), await r.text()]))
    }
    expect((await answers())[0]).toEqual([307, '/login', ''])
    // The same address a moment later, after the logout
    await db.$transaction((tx) => deleteUserSessions(tx, id))
    expect((await answers())[1]).toEqual([307, '/login?expired=1', ''])
  })
})
