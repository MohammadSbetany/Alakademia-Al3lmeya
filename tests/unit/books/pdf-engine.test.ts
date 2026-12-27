import { expect, it, vi } from 'vitest'
import { createPdfEngine } from '@/components/books/pdf'
import { testPdf } from '../../../scripts/test-pdf'

// Node.js has no browser worker, so pdfjs keeps the address of its own one
vi.mock('pdfjs-dist/legacy/build/pdf.min.mjs', async () => ({
  ...(await import('pdfjs-dist/legacy/build/pdf.mjs')), GlobalWorkerOptions: {},
}))

it('gives the number of pages, and each page', async () => {
  const engine = await createPdfEngine()
  const file = engine.open(new Uint8Array(testPdf({ pages: 3 })))
  expect(await file.count).toBe(3)
  const [first, third] = [await file.page, await file.pageAt(3)]
  expect(first.width).toBeGreaterThan(0)
  expect([third.width, third.height]).toEqual([first.width, first.height])
  await expect(file.pageAt(4)).rejects.toThrow()
  file.destroy()
  engine.destroy()
})

it('refuses a broken file, also when nobody asks for the number of pages', async () => {
  const engine = await createPdfEngine()
  const file = engine.open(new Uint8Array([1, 2, 3]))
  await expect(file.page).rejects.toThrow()
  await expect(file.count).rejects.toThrow()
  engine.open(new Uint8Array([1])) // Nobody waits for this one: Vitest fails on an unhandled error
  await new Promise((resolve) => setTimeout(resolve, 50))
  engine.destroy()
})
