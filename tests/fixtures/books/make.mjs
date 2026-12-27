import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { picturePdf } from '../../../scripts/test-pdf.ts'

// Made jpx.pdf and jbig2.pdf, once. The tests use the two files and never run this. It needs opj_compress of
// OpenJPEG (brew install openjpeg). From the main folder: node tests/fixtures/books/make.mjs

const [WIDTH, HEIGHT] = [64, 80]

// JPEG 2000: steps of grey
const dir = mkdtempSync(join(tmpdir(), 'jpx-'))
const grey = Buffer.from(Array.from({ length: WIDTH * HEIGHT }, (_, i) => ((i % WIDTH) >> 3) * 32))
writeFileSync(join(dir, 'a.pgm'), Buffer.concat([Buffer.from(`P5\n${WIDTH} ${HEIGHT}\n255\n`), grey]))
execFileSync('opj_compress', ['-i', 'a.pgm', '-o', 'a.jp2', '-r', '4'], { cwd: dir })
writeFileSync(join(import.meta.dirname, 'jpx.pdf'), picturePdf(readFileSync(join(dir, 'a.jp2')), 'JPXDecode', WIDTH, HEIGHT, 8))
rmSync(dir, { recursive: true })

// JBIG2: a black square, columns 16 to 47 of the lines 20 to 59, written by hand in the code of a fax (T.6)
const bits = [
  '1'.repeat(20), // White lines, the same as the line above
  '001' + '101010' + '000001101010' + '1', // 16 white, 32 black, then white
  '111'.repeat(39), // The same as the line above
  '0001' + '1', // White again
  '1'.repeat(19),
  '000000000001'.repeat(2), // The end
].join('')
const fax = Buffer.from(bits.match(/.{1,8}/g).map((byte) => parseInt(byte.padEnd(8, '0'), 2)))
const numbers = (...values) => {
  const buffer = Buffer.alloc(values.length * 4)
  values.forEach((value, i) => buffer.writeUInt32BE(value, i * 4))
  return buffer
}
const segment = (number, type, data) =>
  Buffer.concat([numbers(number), Buffer.from([type, 0, 1]), numbers(data.length), data])
const pageInfo = Buffer.concat([numbers(WIDTH, HEIGHT, 0, 0), Buffer.from([0, 0, 0])])
const region = Buffer.concat([numbers(WIDTH, HEIGHT, 0, 0), Buffer.from([0, 1]), fax])
const jbig2 = Buffer.concat([segment(0, 48, pageInfo), segment(1, 38, region)])
writeFileSync(join(import.meta.dirname, 'jbig2.pdf'), picturePdf(jbig2, 'JBIG2Decode', WIDTH, HEIGHT, 1))
