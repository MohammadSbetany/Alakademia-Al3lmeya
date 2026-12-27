import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { createSession } from '@/lib/auth'
import { originalKey, pageKey } from '@/lib/books'
import { db } from '@/lib/db'
import { createLocalStorage } from '@/lib/storage/local'
import { user, year } from '../academics/world'
import { root, startBuiltServer } from '../setup/built-server'
import { booksUnchanged, newBook, newFile, newUpload, readyUpload, teach, versionOf } from './world'

// Every page, route and action of the books against every kind of visitor, through the real answers of the built site.
// A new one without a row makes the first test fail.

const BYTES = new Uint8Array(Buffer.from('%PDF-1.7 text of a book'.padEnd(1000))) // The size that newBook() gives
const SECRET_NAME = 'secret-name.pdf'
const TITLE = 'عنوان سري'

type Book = Awaited<ReturnType<typeof newBook>> & { version: string; oldFileId: string; uploadId: string; waitingId: string }
type Visitor = 'visitor' | 'former' | 'student' | 'other' | 'teacher' | 'admin'
type Row = {
  /** Only for routes and actions that change data */
  method?: string
  path: (book: Book) => string
  body?: (book: Book) => object | Uint8Array<ArrayBuffer>
  /** The status, and where the answer leads to or its error */
  answers: Record<Visitor, string>
}

const LOGIN = { visitor: '307 /login', former: '307 /login?expired=1' }
const NOT_HERE = '307 /403'
const pageOfAdmin = { ...LOGIN, student: NOT_HERE, other: NOT_HERE, teacher: NOT_HERE, admin: '200' }
const REFUSED = '403 auth.actionForbidden'
const routeOfAdmin = { ...LOGIN, student: REFUSED, other: REFUSED, teacher: REFUSED, admin: '200' }
const NO_ADMIN = '200 auth.actionForbidden'
const actionOfAdmin = {
  visitor: '200 /login', former: '200 /login?expired=1', student: NO_ADMIN, other: NO_ADMIN, teacher: NO_ADMIN, admin: '200',
}
const FORBIDDEN = '403 forbidden'
const pageFile = { ...LOGIN, student: FORBIDDEN, other: FORBIDDEN, teacher: '200', admin: '200' }

const action = (body: (book: Book) => object): Row =>
  ({ method: 'POST', path: ({ subjectId }) => `/admin/books/${subjectId}`, body, answers: actionOfAdmin })
const base = ({ subjectId, version }: Book) => ({ subjectId, version })

const ROWS: Record<string, Row> = {
  'app/admin/books/page.tsx': { path: () => '/admin/books', answers: pageOfAdmin },
  'app/admin/books/[subjectId]/page.tsx': { path: ({ subjectId }) => `/admin/books/${subjectId}`, answers: pageOfAdmin },
  'app/admin/books/files/[fileId]/page.tsx': { path: ({ uploadId }) => `/admin/books/files/${uploadId}`, answers: pageOfAdmin },
  'app/books/page.tsx': {
    path: () => '/books', answers: { ...LOGIN, student: '200', other: '200', teacher: '200', admin: NOT_HERE },
  },
  'app/books/[editionId]/page.tsx': {
    path: ({ id }) => `/books/${id}`, answers: { ...LOGIN, student: NOT_HERE, other: NOT_HERE, teacher: '200', admin: '200' },
  },
  'app/books/problem/page.tsx': {
    path: () => '/books/problem?reason=hidden', answers: { ...LOGIN, student: '200', other: '200', teacher: '200', admin: '200' },
  },
  'app/api/books/files/[fileId]/pages/[page]/route.ts#GET': { path: ({ fileId }) => `/api/books/files/${fileId}/pages/1`, answers: pageFile },
  'app/api/books/files/[fileId]/pages/[page]/route.ts#HEAD': {
    method: 'HEAD', path: ({ fileId }) => `/api/books/files/${fileId}/pages/1`, answers: { ...pageFile, student: '403', other: '403' },
  },
  'app/api/books/uploads/[uploadId]/parts/[part]/route.ts#PUT': {
    method: 'PUT', path: ({ waitingId }) => `/api/books/uploads/${waitingId}/parts/1`, body: () => BYTES, answers: routeOfAdmin,
  },
  'app/api/books/uploads/[uploadId]/check/route.ts#POST': {
    method: 'POST', path: ({ uploadId }) => `/api/books/uploads/${uploadId}/check`, answers: routeOfAdmin,
  },
  'app/api/books/editions/[editionId]/position/route.ts#PUT': {
    method: 'PUT', path: ({ id }) => `/api/books/editions/${id}/position`, body: ({ fileId }) => ({ fileId, page: 1 }),
    answers: { ...routeOfAdmin, teacher: '200' },
  },
  'pages/api/books/files/[fileId]/download.ts': {
    path: ({ fileId }) => `/api/books/files/${fileId}/download`,
    answers: {
      visitor: '303 /login?expired=1', former: '303 /login?expired=1', student: '303 /403', other: '303 /403', teacher: '200', admin: '200',
    },
  },
  'app/actions/books.ts#startBookUpload': action(({ subjectId }) => ({ subjectId, fileName: 'a.pdf', sizeBytes: 10 })),
  'app/actions/books.ts#cancelBookUpload': action(({ waitingId }) => ({ uploadId: waitingId })),
  'app/actions/books.ts#previewBookChange': action(({ subjectId, id }) => ({ subjectId, change: { kind: 'replace', editionId: id } })),
  'app/actions/books.ts#publishBook': action((book) =>
    ({ ...base(book), uploadId: book.uploadId, target: { kind: 'replace', editionId: book.id } })),
  'app/actions/books.ts#restoreBookFile': action((book) => ({ ...base(book), fileId: book.oldFileId })),
  'app/actions/books.ts#updateBookEdition': action((book) => ({ ...base(book), editionId: book.id, title: 'x', startYearId: null })),
  'app/actions/books.ts#setBookEditionHidden': action((book) => ({ ...base(book), editionId: book.id, hidden: true })),
}
const names = Object.keys(ROWS)

let server: Awaited<ReturnType<typeof startBuiltServer>>
let yearId: string
let actionIds: Record<string, string>
const cookies = { visitor: '' } as Record<Visitor, string>
let teacherId: string

async function logIn(visitor: Visitor, role: Role): Promise<string> {
  const id = await user(role)
  const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
  cookies[visitor] = `session=${token}`
  return id
}

beforeAll(async () => {
  yearId = await year(2030)
  server = await startBuiltServer()
  const { node } = JSON.parse(readFileSync(join(root, '.next/server/server-reference-manifest.json'), 'utf8'))
  actionIds = Object.fromEntries(Object.entries(node as Record<string, { exportedName: string }>).map(([id, { exportedName }]) => [exportedName, id]))
  await logIn('admin', 'ADMIN')
  await logIn('student', 'STUDENT')
  teacherId = await logIn('teacher', 'TEACHER')
  await teach(await logIn('other', 'TEACHER'), (await newBook(yearId)).offeringId)
  // Deactivated a moment ago, and the session is still there
  await db.user.update({ where: { id: await logIn('former', 'ADMIN') }, data: { deactivatedAt: new Date() } })
}, 30_000)
afterAll(() => server?.stop())

/** A book of the teacher, with an older file, a checked upload and one that waits for its bytes */
async function prepare(): Promise<Book> {
  const book = await newBook(yearId, { title: TITLE })
  await teach(teacherId, book.offeringId)
  const { id: oldFileId } = await newFile(book.id, { originalName: SECRET_NAME })
  const { id: uploadId } = await readyUpload(book.subjectId, { originalName: SECRET_NAME })
  const storage = createLocalStorage(process.env.STORAGE_LOCAL_DIR!)
  for (const id of [book.fileId, uploadId]) {
    await storage.put(originalKey(id), BYTES)
    await storage.put(pageKey(id, 1), BYTES)
  }
  const waiting = await newUpload(book.subjectId, { sizeBytes: BYTES.length })
  await db.bookUpload.update({
    where: { id: waiting.id }, data: { storageUploadId: await storage.startUpload(originalKey(waiting.id)) },
  })
  return { ...book, version: await versionOf(book.subjectId), oldFileId, uploadId, waitingId: waiting.id }
}

async function ask(name: string, book: Book, cookie: string, origin = server.url) {
  const { method = 'GET', path, body } = ROWS[name]
  const input = body?.(book)
  const isAction = name.startsWith('app/actions/')
  const headers = {
    cookie, origin,
    ...(isAction ? { 'next-action': actionIds[name.split('#')[1]] } : !(input instanceof Uint8Array) && { 'content-type': 'application/json' }),
  }
  const data = input instanceof Uint8Array ? input : input && JSON.stringify(isAction ? [input] : input)
  const response = await fetch(server.url + path(book), { method, headers, body: data, redirect: 'manual' })
  const text = await response.text()
  const place = response.headers.get('location') ?? response.headers.get('x-action-redirect')?.split(';')[0]
  const error = isAction || name.includes('/route.ts') ? /"(?:error|reason)":"([\w.]+)"/.exec(text)?.[1] : undefined
  return { answer: [response.status, place ?? error].filter(Boolean).join(' '), text, headers: response.headers }
}

it('has a row for everything about the books that a browser can ask for', () => {
  const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => /^(app|pages)\/.*books/.test(file) && /\.[jt]sx?$/.test(file) && !/\/(loading|layout|error|not-found)\.tsx$/.test(file))
  const found = files.flatMap((file) => {
    if (!/route\.ts$|actions\//.test(file)) return [file]
    const code = readFileSync(join(root, 'src', file), 'utf8')
    return [...code.matchAll(/^export (?:async function|const) (\w+)/gm)].map(([, name]) => `${file}#${name}`)
  })
  expect(names.sort()).toEqual(found.sort())
})

it.each(names)('answers each visitor as planned, and tells the others nothing: %s', async (name) => {
  const { answers } = ROWS[name]
  const book = await prepare()
  const secrets = [
    book.name, TITLE, SECRET_NAME, 'text of a book', book.fileId, book.oldFileId, originalKey(book.fileId), process.env.STORAGE_LOCAL_DIR!,
  ]
  const isRefused = (visitor: Visitor) => answers[visitor] !== '200'
  const visitors = Object.keys(answers) as Visitor[]
  // The admin is the last one, because the changes of admin work
  for (const visitor of visitors) {
    const run = () => ask(name, book, cookies[visitor])
    const { answer, text, headers } = isRefused(visitor) ? await booksUnchanged(run) : await run()
    expect([visitor, answer]).toEqual([visitor, answers[visitor]])
    expect(headers.get('cache-control')).toContain('no-store')
    expect(headers.get('x-content-type-options')).toBe('nosniff')
    // The address that was asked for is in the answer of a page
    const asked = ROWS[name].path(book)
    const mayRead = !isRefused(visitor) && ['teacher', 'admin'].includes(visitor)
    if (!mayRead) for (const secret of secrets) if (!asked.includes(secret)) expect(text).not.toContain(secret)
    // Nobody sees where the files are, also not admin
    expect(text).not.toContain(originalKey(book.fileId))
    expect(text).not.toContain(process.env.STORAGE_LOCAL_DIR!)
  }
}, 20_000)

const changing = names.filter((name) => !['GET', 'HEAD'].includes(ROWS[name].method ?? 'GET'))
it.each(changing)('changes nothing for a request of another site: %s', async (name) => {
  const book = await prepare()
  for (const origin of ['https://evil.example', 'null', `${server.url}.evil.example`, server.url.replace(/\d+$/, '1')]) {
    const { answer, text } = await booksUnchanged(() => ask(name, book, cookies.admin, origin))
    expect([origin, answer]).toEqual([origin, name.startsWith('app/actions/') ? '500' : REFUSED])
    expect(text).not.toContain(book.name)
  }
})

it('logs no key, name or session', () => {
  for (const secret of ['original.pdf', SECRET_NAME, TITLE, ...Object.values(cookies).filter(Boolean).map((cookie) => cookie.slice(8))]) {
    expect(server.output()).not.toContain(secret)
  }
})
