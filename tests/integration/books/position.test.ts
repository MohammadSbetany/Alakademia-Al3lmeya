import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { PUT } from '@/app/api/books/editions/[editionId]/position/route'
import { startPage } from '@/lib/books'
import { db } from '@/lib/db'
import { year } from '../academics/world'
import { logInAs } from '../setup/log-in'
import { logInAsStudentOf, logInAsTeacherOf, newBook, replaceFile } from './world'

let yearId: string
beforeAll(async () => {
  yearId = await year(2030)
})
beforeEach(clearCookies)

type Input = { fileId?: unknown; page?: unknown; [extra: string]: unknown }
async function save(editionId: string, input: Input | string, headers: Record<string, string> = {}) {
  const body = typeof input === 'string' ? input : JSON.stringify(input)
  const request = new Request('https://academy.example/api', { method: 'PUT', body })
  const all = {
    host: 'academy.example', origin: 'https://academy.example', 'content-type': 'application/json',
    'content-length': String(body.length), ...headers,
  }
  // Request does not take every header, but Next.js gives them all to the route
  Object.defineProperty(request, 'headers', { value: new Headers(all) })
  const response = await PUT(request, { params: Promise.resolve({ editionId }) })
  return { status: response.status, ...(await response.json()) }
}
const SAVED = { status: 200, success: true, data: null }
const STALE = { status: 200, success: false, error: 'academics.staleData' }
const FORBIDDEN = { status: 403, success: false, error: 'auth.actionForbidden' }
const positions = (editionId: string) => db.readingPosition.findMany({ where: { editionId }, select: { userId: true, page: true } })
const as = (id: string, role: Role = 'TEACHER') => ({ id, role })

describe('the last page', () => {
  it('is saved and read, and the last save wins', async () => {
    const { id, fileId, offeringId } = await newBook(yearId)
    const teacher = await logInAsTeacherOf({ offeringId })
    expect(await startPage(as(teacher.id), id, 3)).toBe(1)
    for (const page of [2, 3]) expect(await save(id, { fileId, page })).toEqual(SAVED)
    expect(await positions(id)).toEqual([{ userId: teacher.id, page: 3 }])
    expect(await startPage(as(teacher.id), id, 3)).toBe(3)
    // A new file with fewer pages (9.13)
    expect(await startPage(as(teacher.id), id, 2)).toBe(2)
  })

  it('belongs to one user, also when admin reads the same book', async () => {
    const { id, fileId, offeringId } = await newBook(yearId)
    const first = await logInAsTeacherOf({ offeringId })
    await save(id, { fileId, page: 2 })
    const admin = await logInAs('ADMIN')
    expect(await startPage(as(admin.id, 'ADMIN'), id, 3)).toBe(1)
    await save(id, { fileId, page: 3 })
    expect(await startPage(as(first.id), id, 3)).toBe(2)
    // Nobody can name another user
    expect(await save(id, { fileId, page: 1, userId: first.id })).toEqual(STALE)
    expect(await startPage(as(first.id), id, 3)).toBe(2)
  })

  it('of a student is saved for the own book, and never for the book of another class', async () => {
    const [own, other] = [await newBook(yearId), await newBook(yearId)]
    const classmate = await logInAsStudentOf(own)
    expect(await save(own.id, { fileId: own.fileId, page: 3 })).toEqual(SAVED)
    const student = await logInAsStudentOf(own)
    expect(await save(other.id, { fileId: other.fileId, page: 2 })).toEqual(FORBIDDEN)
    expect(await save(own.id, { fileId: other.fileId, page: 2 })).toEqual(STALE)
    expect(await startPage(as(student.id, 'STUDENT'), own.id, 3)).toBe(1) // Not the page of the classmate
    expect(await save(own.id, { fileId: own.fileId, page: 2 })).toEqual(SAVED)
    expect(await startPage(as(classmate.id, 'STUDENT'), own.id, 3)).toBe(3)
    expect(await positions(other.id)).toEqual([])
  })

  // Only these two files may touch the table, and both ask only with the ID of the reader
  it('is not used anywhere else in the site', () => {
    const src = join(import.meta.dirname, '../../../src')
    const users = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => file !== 'lib/db/queries/database-rules.ts') // Only the names of its constraints
      .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('generated/'))
      .filter((file) => /readingPosition|reading_positions|findPosition|savePosition/.test(readFileSync(join(src, file), 'utf8')))
    expect(users.sort()).toEqual(['lib/books/position.ts', 'lib/db/queries/books.ts'])
  })

  it('is refused for a hidden book, a book of others and an unknown one', async () => {
    const hidden = await newBook(yearId, { hiddenAt: new Date() })
    const other = await newBook(yearId)
    await logInAsTeacherOf(hidden)
    expect(await save(hidden.id, { fileId: hidden.fileId, page: 1 })).toEqual(FORBIDDEN)
    expect(await save(other.id, { fileId: other.fileId, page: 1 })).toEqual(FORBIDDEN)
    for (const id of [randomUUID(), 'x', '']) expect(await save(id, { fileId: other.fileId, page: 1 })).toEqual(FORBIDDEN)
    await logInAs('STUDENT')
    expect(await save(other.id, { fileId: other.fileId, page: 1 })).toEqual(FORBIDDEN)
    expect([...(await positions(hidden.id)), ...(await positions(other.id))]).toEqual([])
  })

  it('is not saved for an old file, a page that does not exist, or a wrong input', async () => {
    const { id, fileId: oldId, offeringId } = await newBook(yearId)
    const fileId = await replaceFile(id)
    await logInAsTeacherOf({ offeringId })
    const wrong: (Input | string)[] = [
      { fileId: oldId, page: 1 }, { fileId: randomUUID(), page: 1 }, { fileId, page: 4 }, { fileId, page: 0 }, { fileId, page: 1.5 },
      { fileId, page: '1' }, { fileId }, { page: 1 }, { fileId: 'x', page: 1 }, 'x', '',
    ]
    for (const input of wrong) expect([input, await save(id, input)]).toEqual([input, STALE])
    expect(await save(id, { fileId, page: 1 }, { 'content-type': 'text/plain' })).toEqual(STALE)
    expect(await positions(id)).toEqual([])
  })

  it('is refused for another site, a visitor and a deactivated user', async () => {
    const { id, fileId, offeringId } = await newBook(yearId)
    expect(await redirectOf(() => save(id, { fileId, page: 1 }))).toBe('/login')
    const teacher = await logInAsTeacherOf({ offeringId })
    for (const origin of ['https://evil.example', 'null', '']) {
      expect(await save(id, { fileId, page: 1 }, { origin })).toEqual(FORBIDDEN)
    }
    await db.user.update({ where: { id: teacher.id }, data: { deactivatedAt: new Date() } })
    expect(await redirectOf(() => save(id, { fileId, page: 1 }))).toBe('/login?expired=1')
    expect(await positions(id)).toEqual([])
  })

  it('survives saves at the same moment, 10 rounds', async () => {
    const log = vi.spyOn(console, 'error')
    for (let round = 0; round < 10; round++) {
      const { id, fileId, offeringId } = await newBook(yearId)
      await logInAsTeacherOf({ offeringId })
      const all = await Promise.all([1, 2, 3, 1, 2, 3].map((page) => save(id, { fileId, page })))
      expect(all).toEqual(Array(6).fill(SAVED))
      expect(await positions(id)).toHaveLength(1)
    }
    expect(log).not.toHaveBeenCalled()
    log.mockRestore()
  })
})
