import { execFileSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readdirSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { makeTestBooks } from '../../../scripts/make-test-books'

const MEGABYTE = 1024 * 1024
let folder: string

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'test-books-'))
  writeFileSync(join(folder, 'questions.docx'), 'mine')
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await makeTestBooks(folder)
  log.mockRestore()
}, 60_000)
afterAll(() => rmSync(folder, { recursive: true, force: true }))

/** The list of pages is at the beginning of the file */
function start(name: string): string {
  const file = openSync(join(folder, name), 'r')
  const bytes = Buffer.alloc(200)
  readSync(file, bytes)
  closeSync(file)
  return bytes.toString('latin1')
}

it('makes a book of 150 MB and a book of 500 pages, which the site accepts, and leaves other files alone', () => {
  expect(readdirSync(folder).sort()).toEqual(['questions.docx', 'test-book-150-mb.pdf', 'test-book-500-pages.pdf'])
  const size = (name: string) => statSync(join(folder, name)).size / MEGABYTE
  expect(start('test-book-150-mb.pdf')).toMatch(/^%PDF-1\.7[^]*\/Type\/Pages\/Count 300\//)
  expect(size('test-book-150-mb.pdf')).toBeGreaterThanOrEqual(149.5)
  expect(size('test-book-150-mb.pdf')).toBeLessThan(151)
  expect(start('test-book-500-pages.pdf')).toMatch(/\/Type\/Pages\/Count 500\//)
  expect(size('test-book-500-pages.pdf')).toBeLessThan(500)
})

it('is kept out of Git', () => {
  const root = join(import.meta.dirname, '../../..')
  // Fails when the path is not ignored
  expect(execFileSync('git', ['check-ignore', 'samples/test-book-150-mb.pdf'], { cwd: root, encoding: 'utf8' }).trim()).toBe('samples/test-book-150-mb.pdf')
})
