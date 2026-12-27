import { mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { writePdf } from './test-pdf'

// Two large generated books for the tests on real phones (books-library, task 45). Never a real book.
// npm run make:test-books writes them to samples/, which is not in Git

const MEGABYTE = 1024 * 1024
export const TEST_BOOKS = [
  // The book of requirement 10.2
  { name: 'test-book-150-mb.pdf', pages: 300, imageBytes: (150 * MEGABYTE) / 300 },
  // The book of requirement 10.7
  { name: 'test-book-500-pages.pdf', pages: 500, imageBytes: MEGABYTE / 2 },
]

/** Other files in the folder stay */
export async function makeTestBooks(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true })
  for (const { name, ...options } of TEST_BOOKS) {
    const path = join(folder, name)
    await writePdf(path, options)
    console.log(`${path}: ${options.pages} pages, ${Math.round((await stat(path)).size / MEGABYTE)} MB`)
  }
}

if (import.meta.main) await makeTestBooks(join(import.meta.dirname, '../samples'))
