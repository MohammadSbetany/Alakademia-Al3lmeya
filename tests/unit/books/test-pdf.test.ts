import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { brokenPage, cutPdf, noPages, pdfPieces, testPdf, wrongStartxref } from '../../../scripts/test-pdf'

const wasmUrl = `${join(import.meta.dirname, '../../../node_modules/pdfjs-dist/wasm')}/`
const openPdf = (bytes: Buffer, password?: string) =>
  getDocument({ data: new Uint8Array(bytes), password, verbosity: 0, wasmUrl, useWorkerFetch: false }).promise

async function textOf(pdf: PDFDocumentProxy, page: number) {
  const { items } = await (await pdf.getPage(page)).getTextContent()
  return items.map((item) => ('str' in item ? item.str : '')).join('')
}
/** The first picture of page 1 as pdfjs decodes it */
async function pictureOf(pdf: PDFDocumentProxy) {
  const page = await pdf.getPage(1)
  const { fnArray, argsArray } = await page.getOperatorList()
  const name = argsArray[fnArray.findIndex((_, i) => typeof argsArray[i]?.[0] === 'string' && argsArray[i][0].startsWith('img_'))]?.[0]
  return new Promise<{ width: number; height: number; data?: Uint8Array }>((resolve) => page.objs.get(name, resolve))
}
const fixture = (name: string) => readFileSync(join(import.meta.dirname, '../../fixtures/books', name))

describe('the PDF files for tests', () => {
  const good = testPdf({ pages: 12 })

  it('have the text PAGE n on each page', async () => {
    const pdf = await openPdf(good)
    expect(pdf.numPages).toBe(12)
    expect([await textOf(pdf, 1), await textOf(pdf, 12)]).toEqual(['PAGE 1', 'PAGE 12'])
    expect(testPdf({ pages: 12 }).equals(good)).toBe(true)
  })

  it('have pictures of the wanted size', async () => {
    const options = { pages: 3, imageBytes: 200_000 }
    const bytes = testPdf(options)
    expect(bytes.length).toBeGreaterThan(600_000)
    expect(bytes.length).toBeLessThan(605_000)
    expect(Buffer.concat([...pdfPieces(options)]).equals(bytes)).toBe(true)
    const pdf = await openPdf(bytes)
    expect(await textOf(pdf, 3)).toBe('PAGE 3')
    expect(await pictureOf(pdf)).toMatchObject({ width: 1000, height: 200 })
  })

  it('open without a password when they have only an owner password', async () => {
    const bytes = testPdf({ pages: 2, lock: { password: '' } })
    expect(bytes.includes('PAGE')).toBe(false)
    expect(bytes.includes('/Encrypt')).toBe(true)
    expect(await textOf(await openPdf(bytes), 2)).toBe('PAGE 2')
  })

  it('open only with their password', async () => {
    const bytes = testPdf({ pages: 2, lock: { password: 'test' } })
    await expect(openPdf(bytes)).rejects.toMatchObject({ name: 'PasswordException' })
    await expect(openPdf(bytes, 'wrong')).rejects.toMatchObject({ name: 'PasswordException' })
    expect(await textOf(await openPdf(bytes, 'test'), 2)).toBe('PAGE 2')
  })

  it('can be repaired when only the place of the page list is wrong', async () => {
    expect(wrongStartxref(good).equals(good)).toBe(false)
    expect((await openPdf(wrongStartxref(good))).numPages).toBe(12)
  })

  it('cannot be read completely when they are cut', async () => {
    const cut = cutPdf(good)
    expect(cut.length).toBeLessThan(good.length)
    expect(cut.subarray(0, 8).toString()).toBe('%PDF-1.7')
    await expect(openPdf(cut).then((pdf) => pdf.getPage(12))).rejects.toThrow()
  })

  it('have one page that cannot be read', async () => {
    const pdf = await openPdf(brokenPage(good, 7))
    expect(await textOf(pdf, 6)).toBe('PAGE 6')
    await expect(pdf.getPage(7)).rejects.toThrow()
    expect(() => brokenPage(good, 13)).toThrow('No such page')
  })

  it('have no pages', async () => {
    const pages = await openPdf(noPages()).then((pdf) => pdf.numPages, (error: Error) => error.name)
    expect([0, 'InvalidPDFException']).toContain(pages)
  })
})

describe('the committed files', () => {
  it.each([
    ['jpx.pdf', '/JPXDecode'],
    ['jbig2.pdf', '/JBIG2Decode'],
  ])('%s has a picture that pdfjs can decode', async (name, filter) => {
    const bytes = fixture(name)
    expect(bytes.length).toBeLessThan(2000)
    expect(bytes.includes(filter)).toBe(true)
    const picture = await pictureOf(await openPdf(bytes))
    expect(picture).toMatchObject({ width: 64, height: 80 })
    expect(new Set(picture.data).size).toBeGreaterThan(1)
  })
})
