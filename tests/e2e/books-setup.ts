import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, type BrowserContext, type TestInfo } from '@playwright/test'
import { testPdf, writePdf, type PdfOptions } from '../../scripts/test-pdf'
import { test as base } from './test'
import { db, insertStudent, newPerson } from './db'
import { e2eEnv } from './env'

// What the browser tests of the books share

const problems: string[] = []

/** Collects what no page of the site may do: break its policy, or ask another computer */
export async function watch(context: BrowserContext) {
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) =>
      console.error(`securitypolicyviolation ${event.violatedDirective} ${event.blockedURI}`)
    )
  })
  context.on('console', (message) => {
    if (/securitypolicyviolation|Content.Security.Policy/i.test(message.text())) problems.push(message.text())
  })
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && url.hostname !== 'localhost') problems.push(url.href)
  })
}

let folder: string | undefined

export const test = base.extend<{ watched: void }>({
  watched: [
    async ({ context }, use) => {
      problems.length = 0
      await watch(context)
      await use()
      expect(problems, 'policy violations and requests to other computers').toEqual([])
    },
    { auto: true },
  ],
})

test.afterAll(async () => {
  if (folder) rmSync(folder, { recursive: true, force: true })
  folder = undefined
  await db.$disconnect()
})

function newPath(name: string): string {
  folder ??= mkdtempSync(join(tmpdir(), 'e2e-books-'))
  return join(folder, name)
}

/** A file in a folder of this run */
export function bookFile(name: string, content: Buffer): string {
  const path = newPath(name)
  writeFileSync(path, content)
  return path
}

/** A book that is too large to hold in memory */
export async function largeBook(name: string, options: PdfOptions): Promise<string> {
  const path = newPath(name)
  await writePdf(path, options)
  return path
}

export const testBook = (name: string, options: PdfOptions) => bookFile(name, testPdf(options))

/** A subject of its own for one test, in every project and repeated run */
export async function newSubject(label: string) {
  const name = `${label} ${randomUUID().slice(0, 8)}`
  return db.subject.create({ data: { name }, select: { id: true, name: true } })
}

/** Publishes the file for the subject, or in the place of the file of this edition */
export async function publish(subjectId: string, path: string, editionId?: string) {
  const args = ['--import', './scripts/register-ts.mjs', 'tests/e2e/publish-book.ts', subjectId, path]
  await promisify(execFile)(process.execPath, editionId ? [...args, editionId] : args, {
    env: { ...process.env, ...e2eEnv() },
  })
  return db.bookEdition.findFirstOrThrow({ where: { subjectId }, select: { id: true, currentFileId: true } })
}

/** A new student who takes the subject now, in a class of the year of the seed */
export async function newReader(testInfo: TestInfo, group: number, number: number, subjectId: string) {
  const year = await db.academicYear.findFirstOrThrow({ orderBy: { startDate: 'asc' }, select: { id: true } })
  const { id: klass } = await db.class.create({
    data: { name: `صف ${randomUUID().slice(0, 8)}`, academicYearId: year.id, studyYear: 1 },
  })
  const { id: offering } = await db.offering.create({ data: { subjectId, academicYearId: year.id, semester: 'FIRST' } })
  await db.classSubject.create({
    data: { classId: klass, offeringId: offering, subjectId, semester: 'FIRST', createdAt: new Date() },
  })
  const person = newPerson(testInfo, group, number)
  await insertStudent(person, { klass, offering })
  return person
}
