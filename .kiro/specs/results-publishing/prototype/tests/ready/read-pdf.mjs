import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
const doc = await getDocument({ data: new Uint8Array(readFileSync(process.argv[2])), verbosity: 0 }).promise
const pages = []
let size
for (let i = 1; i <= doc.numPages; i++) {
  const page = await doc.getPage(i); size ??= page.view.slice(2).map(Math.round)
  pages.push((await page.getTextContent()).items.map((x) => x.str).join(' '))
}
process.stdout.write(JSON.stringify({ pages, info: (await doc.getMetadata()).info, size }))
