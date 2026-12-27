import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'

// Small PDF files for tests and for the sample book of the development seed. Never a real book.
// By hand: node scripts/test-pdf.ts <pages> <bytes of the image on each page> <file>

type Lock = {
  /** The password to open the file. '' is a file with only an owner password, which everybody can open */
  password: string
}
export type PdfOptions = {
  pages: number
  /** Each page gets a picture of noise with this size, which cannot be compressed. Without it, only the text PAGE 1 */
  imageBytes?: number
  /** All pages show the picture of page 1, which is in the file once */
  sharedImage?: boolean
  lock?: Lock
}
type Image = { dictionary: string; data: Buffer }

const IMAGE_WIDTH = 1000

/** The same noise for the same page, so the same options always give the same file */
function noise(size: number, seed: number): Buffer {
  const words = new Uint32Array(Math.ceil(size / 4))
  let x = (seed * 2654435761) >>> 0 || 1
  for (let i = 0; i < words.length; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    words[i] = x
  }
  return Buffer.from(words.buffer, 0, size)
}

/** The file in pieces, so that a large one never has to fit into memory */
export function* pdfPieces({ pages, imageBytes, sharedImage, lock }: PdfOptions): Generator<Buffer> {
  yield* build(pages, lock, (page) => {
    if (!imageBytes || (sharedImage && page > 1)) return null
    const height = Math.max(1, Math.floor(imageBytes / IMAGE_WIDTH))
    const dictionary = `/Width ${IMAGE_WIDTH}/Height ${height}/ColorSpace/DeviceGray/BitsPerComponent 8`
    return { dictionary, data: noise(IMAGE_WIDTH * height, page) }
  }, sharedImage)
}

export const testPdf = (options: PdfOptions): Buffer => Buffer.concat([...pdfPieces(options)])

/** One page with this picture. `filter` is its format, for example JPXDecode for JPEG 2000 */
export function picturePdf(
  data: Buffer, filter: string, width: number, height: number, bits: number, colors = 'DeviceGray'
): Buffer {
  const dictionary = `/Width ${width}/Height ${height}/ColorSpace/${colors}/BitsPerComponent ${bits}/Filter/${filter}`
  return Buffer.concat([...build(1, undefined, () => ({ dictionary, data }))])
}

export async function writePdf(path: string, options: PdfOptions): Promise<void> {
  const file = await open(path, 'w')
  try {
    for (const piece of pdfPieces(options)) await file.write(piece)
  } finally {
    await file.close()
  }
}

// ---- Files that are wrong in one way ----

/** The place of the page list is wrong. Every PDF program repairs this */
export function wrongStartxref(pdf: Buffer): Buffer {
  return Buffer.concat([pdf.subarray(0, pdf.lastIndexOf('startxref')), Buffer.from('startxref\n12345\n%%EOF\n')])
}

/** As after a lost connection: only the first part of the file */
export const cutPdf = (pdf: Buffer, part = 2 / 3): Buffer => pdf.subarray(0, Math.floor(pdf.length * part))

/** All pages are listed, but one of them is empty bytes */
export function brokenPage(pdf: Buffer, page: number): Buffer {
  const broken = Buffer.from(pdf)
  const start = broken.indexOf(`<</Type/Page/Parent 2 0 R/Page ${page}/`)
  if (start < 0) throw new Error('No such page')
  broken.fill(0, start, broken.indexOf('endobj', start))
  return broken
}

export const noPages = (): Buffer => testPdf({ pages: 0 })

/** 100 KB with a list of 100 million objects. Reading it needs more memory than V8 allows, and then the process ends */
export const longListPdf = (): Buffer =>
  packed((_, start) => ({ dictionary: `/Size ${100 << 20}/W[0 0 1]`, data: Buffer.alloc(100 << 20), start }))

/** The page is in a small packed stream, and behind it are many megabytes of spaces */
export function unpackingBomb(megabytes: number): Buffer {
  const page = Buffer.from('<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]>>')
  return withPacked(Buffer.concat([page, Buffer.alloc(megabytes << 20, ' ')]))
}

/** Object 3, the page, is the first one inside the packed object 4 */
function withPacked(page: Buffer): Buffer {
  return packed((places, start) => {
    // Type, place, number
    const rows = [[0, 0], [1, places[1]], [1, places[2]], [2, 4], [1, places[4]], [1, start]]
    const data = Buffer.alloc(rows.length * 6)
    rows.forEach(([type, place], i) => data.writeUInt32BE(place, data.writeUInt8(type, i * 6)))
    return { dictionary: `/Size ${rows.length}/W[1 4 1]`, data, start }
  }, Buffer.concat([Buffer.from('3 0       '), page]))
}

/** One page, with a value that has `depth` lists inside each other. Reading it can use up the stack */
export function deepPdf(depth: number): Buffer {
  const page = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]/X ${'['.repeat(depth)}${']'.repeat(depth)}>>`
  return withPacked(Buffer.from(page))
}

type List = { dictionary: string; data: Buffer; start: number }
/** One page, with a packed list of the objects, as in PDF 1.5 */
function packed(listOf: (places: number[], start: number) => List, content = Buffer.alloc(0)): Buffer {
  const stream = (number: number, dictionary: string, data: Buffer) => {
    const bytes = deflateSync(data, { level: 9 })
    const head = `${number} 0 obj\n<<${dictionary}/Filter/FlateDecode/Length ${bytes.length}>>\nstream\n`
    return Buffer.concat([Buffer.from(head), bytes, Buffer.from('\nendstream\nendobj\n')])
  }
  const pieces = [
    Buffer.from('%PDF-1.7\n'),
    Buffer.from('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n'),
    Buffer.from('2 0 obj\n<</Type/Pages/Count 1/Kids[3 0 R]>>\nendobj\n'),
    Buffer.alloc(0),
    stream(4, '/Type/ObjStm/N 1/First 10', content),
  ]
  const places = pieces.map((_, i) => pieces.slice(0, i).reduce((sum, piece) => sum + piece.length, 0))
  const { dictionary, data, start } = listOf(places, places[4] + pieces[4].length)
  const list = stream(5, `/Type/XRef/Root 1 0 R${dictionary}`, data)
  return Buffer.concat([...pieces, list, Buffer.from(`startxref\n${start}\n%%EOF\n`)])
}

/** About 1 KB with 2 ** depth pages: each list of pages has the next list twice, down to a single page */
export function endlessPages(depth: number): Buffer {
  const lists = Array.from({ length: depth }, (_, i) => `<</Type/Pages/Count ${2 ** (depth - i)}/Kids[${`${i + 3} 0 R `.repeat(2)}]>>`)
  let body = '%PDF-1.7\n'
  let list = '' // Of the objects. Without it, pdfjs repairs the file and then finds only 2 pages
  for (const [i, object] of ['<</Type/Catalog/Pages 2 0 R>>', ...lists, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]>>'].entries()) {
    list += `${String(body.length).padStart(10, '0')} 00000 n \n`
    body += `${i + 1} 0 obj\n${object}\nendobj\n`
  }
  const size = depth + 3
  return Buffer.from(
    `${body}xref\n0 ${size}\n0000000000 65535 f \n${list}trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${body.length}\n%%EOF\n`
  )
}

// ---- The format ----

function* build(
  pages: number, lock: Lock | undefined, imageOf: (page: number) => Image | null, sharedImage = false
): Generator<Buffer> {
  const id = createHash('md5').update(`test ${pages}`).digest()
  const crypt = lock && createLock(lock.password, id)
  const places: number[] = []
  let length = 0
  const count = (text: string | Buffer): Buffer => {
    const piece = typeof text === 'string' ? Buffer.from(text, 'latin1') : text
    length += piece.length
    return piece
  }
  function* object(number: number, dictionary: string, stream?: Buffer): Generator<Buffer> {
    places[number] = length
    if (!stream) return yield count(`${number} 0 obj\n<<${dictionary}>>\nendobj\n`)
    yield count(`${number} 0 obj\n<<${dictionary}/Length ${stream.length}>>\nstream\n`)
    yield count(crypt ? crypt.hide(stream, number) : stream)
    yield count('\nendstream\nendobj\n')
  }

  // 1 catalog, 2 page list, 3 font, 4 lock. Then for each page: page, content, picture
  const first = (page: number) => 5 + (page - 1) * 3
  const numbers = Array.from({ length: pages }, (_, i) => i + 1)
  yield count('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
  yield* object(1, '/Type/Catalog/Pages 2 0 R')
  yield* object(2, `/Type/Pages/Count ${pages}/Kids[${numbers.map((page) => `${first(page)} 0 R`).join(' ')}]`)
  yield* object(3, '/Type/Font/Subtype/Type1/BaseFont/Helvetica')
  yield* object(4, crypt ? crypt.dictionary : '')
  for (const page of numbers) {
    const number = first(page)
    const image = imageOf(page)
    const shown = sharedImage ? first(1) + 2 : image && number + 2
    const resources = `/Font<</F 3 0 R>>${shown ? `/XObject<</I ${shown} 0 R>>` : ''}`
    yield* object(number, `/Type/Page/Parent 2 0 R/Page ${page}/MediaBox[0 0 595 842]/Contents ${number + 1} 0 R/Resources<<${resources}>>`)
    const picture = shown ? 'q 595 0 0 842 0 0 cm /I Do Q\n' : ''
    yield* object(number + 1, '', Buffer.from(`${picture}BT /F 72 Tf 120 400 Td (PAGE ${page}) Tj ET`))
    if (image) yield* object(number + 2, `/Type/XObject/Subtype/Image${image.dictionary}`, image.data)
    else yield* object(number + 2, '')
  }

  const size = 5 + pages * 3
  const start = length
  const lines = Array.from({ length: size - 1 }, (_, i) => `${String(places[i + 1]).padStart(10, '0')} 00000 n \n`)
  yield count(`xref\n0 ${size}\n0000000000 65535 f \n${lines.join('')}`)
  const hex = id.toString('hex')
  const encrypt = crypt ? `/Encrypt 4 0 R/ID[<${hex}><${hex}>]` : ''
  yield count(`trailer\n<</Size ${size}/Root 1 0 R${encrypt}>>\nstartxref\n${start}\n%%EOF\n`)
}

// The old lock of PDF 1.4 with RC4 and 128 bits: short, and every program can read it. Not for real secrets

const md5 = (...data: Buffer[]) => createHash('md5').update(Buffer.concat(data)).digest()
const PADDING = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex')
const padded = (password: string) => Buffer.concat([Buffer.from(password, 'latin1'), PADDING]).subarray(0, 32)

function rc4(key: Buffer, data: Buffer): Buffer {
  const state = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) & 255
    ;[state[i], state[j]] = [state[j], state[i]]
  }
  const result = Buffer.alloc(data.length)
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255
    j = (j + state[i]) & 255
    ;[state[i], state[j]] = [state[j], state[i]]
    result[n] = data[n] ^ state[(state[i] + state[j]) & 255]
  }
  return result
}

function createLock(password: string, id: Buffer) {
  const again = (hash: Buffer) => {
    for (let i = 0; i < 50; i++) hash = md5(hash)
    return hash
  }
  const twentyTimes = (key: Buffer, data: Buffer) => {
    for (let i = 0; i < 20; i++) data = rc4(key.map((byte) => byte ^ i) as Buffer, data)
    return data
  }
  const permissions = Buffer.alloc(4)
  permissions.writeInt32LE(-4)
  const owner = twentyTimes(again(md5(padded('owner'))), padded(password))
  const key = again(md5(padded(password), owner, permissions, id))
  const user = Buffer.concat([twentyTimes(key, md5(PADDING, id)), Buffer.alloc(16)])
  return {
    dictionary: `/Filter/Standard/V 2/R 3/Length 128/P -4/O<${owner.toString('hex')}>/U<${user.toString('hex')}>`,
    hide(stream: Buffer, number: number) {
      const suffix = Buffer.from([number & 255, (number >> 8) & 255, (number >> 16) & 255, 0, 0])
      return rc4(md5(key, suffix), stream)
    },
  }
}

if (import.meta.main) {
  const [pages, imageBytes, path] = process.argv.slice(2)
  await writePdf(path, { pages: Number(pages), imageBytes: Number(imageBytes) })
}
