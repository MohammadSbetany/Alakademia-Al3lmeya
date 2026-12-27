import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

export type ReadPdf = {
  /** The text of each page */
  pages: string[]
  /** Width and height of each page, in points */
  sizes: string[]
  info: Record<string, unknown>
  /** Text that lies outside of the margins, with its page. Then a part of it could be cut off, or lie on other text */
  outside: string[]
}

const POINTS = 72 / 25.4
/** The margins of the template */
const [SIDE, BOTTOM] = [18 * POINTS, 20 * POINTS]

/** Reads the file with another program (pdfjs) than the one that made it */
export async function readPdf(bytes: Uint8Array): Promise<ReadPdf> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 })
  const document = await task.promise
  const read: ReadPdf = { pages: [], sizes: [], info: (await document.getMetadata()).info as Record<string, unknown>, outside: [] }
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number)
    const [, , width, height] = page.view
    const items = (await page.getTextContent()).items.filter((item) => 'str' in item)
    read.pages.push(items.map((item) => item.str).join(' '))
    read.sizes.push(`${Math.round(width)}x${Math.round(height)}`)
    for (const { str, transform, width: length } of items) {
      const [x, y] = transform.slice(4) as [number, number]
      const isFooter = y < BOTTOM && Math.abs(x + length / 2 - width / 2) < 80 && y > 20
      const inside = x >= SIDE - 1 && x + length <= width - SIDE + 1 && y >= BOTTOM - 1 && y <= height - SIDE + 1
      if (str.trim() && !inside && !isFooter) read.outside.push(`page ${number}: ${str.slice(0, 20)}`)
    }
  }
  await task.destroy()
  return read
}

/** Without spaces, because each program sets them a little differently */
export const packed = (text: string) => text.replace(/[\s\u200B-\u200F]/g, '')
