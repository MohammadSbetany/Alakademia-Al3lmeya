import { randomUUID } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { db } from '@/lib/db'
import { originalKey, pageKey } from '@/lib/books'
import { bookStorage } from '@/lib/storage'
import { splitPages } from '@/lib/books/split'

function makePdf(count: number): Buffer {
  const chunks: Buffer[] = []
  const places: number[] = []
  let length = 0
  const add = (d: string | Buffer) => { const b = typeof d === 'string' ? Buffer.from(d, 'latin1') : d; chunks.push(b); length += b.length }
  const obj = (n: number, dict: string, stream?: Buffer) => {
    places[n] = length
    if (!stream) return add(`${n} 0 obj\n<<${dict}>>\nendobj\n`)
    add(`${n} 0 obj\n<<${dict}/Length ${stream.length}>>\nstream\n`); add(stream); add('\nendstream\nendobj\n')
  }
  const first = (p: number) => 4 + (p - 1) * 3
  const ids = Array.from({ length: count }, (_, i) => i + 1)
  add('%PDF-1.7\n')
  obj(1, '/Type/Catalog/Pages 2 0 R')
  obj(2, `/Type/Pages/Count ${count}/Kids[${ids.map((p) => `${first(p)} 0 R`).join(' ')}]`)
  obj(3, '/Type/Font/Subtype/Type1/BaseFont/Helvetica')
  for (const p of ids) {
    const [w, h] = p === 2 ? [1684, 595] : p === 3 ? [10000, 14000] : [595, 842]
    const [iw, ih] = p === 2 ? [2400, 848] : p === 3 ? [5000, 7000] : [1654, 2339]
    const pixels = Buffer.alloc(iw * ih, 255)
    let x = p * 7919
    for (let y = 100; y < ih - 100; y += 60) for (let row = 0; row < 26; row++) for (let col = 100; col < iw - 100; col += 1) {
      x = (x * 1103515245 + 12345) >>> 0
      if ((x >>> 28) < 3 && (row % 9) < 5) pixels[(y + row) * iw + col] = x >>> 24 & 127
    }
    const n = first(p)
    obj(n, `/Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]${p === 4 ? '/Rotate 90' : ''}/Contents ${n + 1} 0 R/Resources<</Font<</F 3 0 R>>/XObject<</I ${n + 2} 0 R>>>>`)
    obj(n + 1, '', Buffer.from(`q ${w} 0 0 ${h} 0 0 cm /I Do Q BT /F ${Math.round(w / 8)} Tf ${w / 5} ${h / 2} Td (PAGE ${p}) Tj ET`))
    obj(n + 2, `/Type/XObject/Subtype/Image/Width ${iw}/Height ${ih}/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/FlateDecode`, deflateSync(pixels, { level: 1 }))
  }
  const size = 4 + count * 3
  const start = length
  add(`xref\n0 ${size}\n0000000000 65535 f \n${Array.from({ length: size - 1 }, (_, i) => `${String(places[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}`)
  add(`trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`)
  return Buffer.concat(chunks)
}

const pdf = makePdf(120)
const admin = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' } })
const subject = await db.subject.create({ data: { name: 'فحص القارئ' } })
const [edition, file] = [randomUUID(), randomUUID()]
let pageBytes = 0
const result = await splitPages({
  size: pdf.length, firstPage: 1, opened: async () => {},
  read: async (a, b) => new Uint8Array(pdf.subarray(a, b)),
  save: async (page, bytes) => { pageBytes += bytes.length; await bookStorage().put(pageKey(file, page), bytes) },
}, { stepBytes: 1e12, stepMs: 1e9, patienceMs: 60_000, heapMb: 1024 })
await bookStorage().put(originalKey(file), new Uint8Array(pdf))
await db.$transaction([
  db.bookEdition.create({ data: { id: edition, subjectId: subject.id, currentFileId: file } }),
  db.bookFile.create({ data: { id: file, editionId: edition, originalName: 'book.pdf', sizeBytes: pdf.length, pageCount: 120, contentHash: 'x', uploadedById: admin.id, uploadedAt: new Date() } }),
])
console.log(JSON.stringify({ edition, file, result, mb: pdf.length / 1e6, avgPageKb: pageBytes / 120e3 }))
process.exit(0)
