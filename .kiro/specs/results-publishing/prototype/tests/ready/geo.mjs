// Text that lies outside of a page, or below the footer. pdf.js leaves such text out or gives its place
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
/** Text outside of the page, or below the footer line */
export async function geo(file) {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise
  const out = []
  for (let i = 1; i <= doc.numPages; i++) { const page = await doc.getPage(i), [, , W, H] = page.view
    for (const x of (await page.getTextContent()).items) { const [, , , , X, Y] = x.transform; if (!x.str.trim()) continue
      if (X < -1 || X + x.width > W + 1 || Y < 5 || Y > H) out.push([i, Math.round(X), Math.round(X + x.width), Math.round(Y), x.str.slice(0, 20)]) } }
  return { pages: doc.numPages, outside: out.length, first: out.slice(0, 3) }
}
