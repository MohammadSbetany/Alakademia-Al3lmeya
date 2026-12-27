import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createDeflateRaw } from 'node:zlib'
import { strToU8, zipSync } from 'fflate'
import * as docx from 'docx'
import { describe, expect, it } from 'vitest'
import { readDocx } from '@/lib/question-import/read-docx'
import { parseQuestions } from '@/lib/question-import/parse-questions'
import { documentXml, lines, makeDocx, t, types } from './make-docx'

const Q = 'ما حكم النية؟\nأ) سنة\nب) فرض\nج) مكروهة\nد) مباحة\nالإجابة: ب\nالصعوبة: سهل'
const error = async (file: Buffer) => { const x = await readDocx(file); return x.success ? 'read' : x.error }
const rss = () => process.memoryUsage().rss / 1048576

describe('files that are refused', () => {
  const good = makeDocx(lines(Q))
  it.each<[string, string, Buffer]>([
    ['empty', 'damaged', Buffer.alloc(0)], ['text', 'notDocx', Buffer.from('ما حكم النية؟')], ['PDF', 'notDocx', Buffer.from('%PDF-1.7')],
    ['old .doc', 'notDocx', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.from('WordDocument', 'utf16le')])],
    ['password', 'password', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.from('EncryptedPackage', 'utf16le')])],
    ['.docm', 'notDocx', makeDocx(lines(Q), { '[Content_Types].xml': strToU8(types('application/vnd.ms-word.document.macroEnabled.main+xml')) })],
    ['Excel', 'notDocx', Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml')) }))],
    ['a plain ZIP', 'notDocx', Buffer.from(zipSync({ 'a.txt': strToU8('x') }))],
    ['cut', 'damaged', good.subarray(0, good.length - 40)], ['cut in the middle', 'damaged', good.subarray(0, 700)],
    ['more than 10 MB', 'tooLarge', Buffer.concat([good, Buffer.alloc(10 * 1048576)])],
    ['broken XML', 'damaged', makeDocx('', {}, documentXml(lines(Q)).replace('</w:body>', ''))],
    ['wrong UTF-8', 'damaged', makeDocx('', { 'word/document.xml': Buffer.concat([Buffer.from(documentXml('').slice(0, -30)), Buffer.from([0xc3, 0x28])]) })],
    ['main part missing', 'damaged', Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types()) }))],
    ['deep nesting', 'damaged', makeDocx('<w:ins>'.repeat(5000) + '</w:ins>'.repeat(5000))],
    ['two parts with one name', 'damaged', makeDocx(lines(Q), { 'WORD/DOCUMENT.XML': strToU8(documentXml('')) })],
  ])('%s: %s', async (_, expected, file) => expect(await error(file)).toBe(expected))
  it('changed bytes never throw', async () => {
    let seed = 7
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const seen = new Set<string>()
    for (let i = 0; i < 1500; i++) {
      const copy = Buffer.from(good)
      for (let j = 0; j < 3; j++) copy[next(copy.length)] = next(256)
      seen.add(await error(copy))
    }
    expect([...seen].every((e) => ['read', 'damaged', 'notDocx', 'password', 'tooLarge'].includes(e))).toBe(true)
  })
})

describe('XML attacks', () => {
  const attack = (dtd: string, text: string) =>
    makeDocx('', {}, documentXml(t('X')).replace('<w:document', `${dtd}<w:document`).replace('X', text))
  it.each([
    ['many entities', '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;">]>', '&c;'],
    ['local file', '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]>', '&a;'],
    ['web address', '<!DOCTYPE x SYSTEM "http://127.0.0.1:9/x.dtd">', 'y'],
    ['unknown entity without DTD', '', '&a;'],
  ])('%s', async (_, dtd, text) => expect(await error(attack(dtd, text))).toBe('damaged'))
})

describe('ZIP bombs', () => {
  it('2,000 MB of the same letter in a small file', async () => {
    // One piece of deflated data that repeats itself: made as a stream, so the test needs no memory
    const deflate = createDeflateRaw({ level: 9 })
    const parts: Buffer[] = []
    deflate.on('data', (d: Buffer) => parts.push(d))
    const head = documentXml('').slice(0, documentXml('').indexOf('<w:sectPr>')) + '<w:p><w:r><w:t>'
    deflate.write(head)
    const block = Buffer.alloc(1048576, 'a')
    for (let i = 0; i < 2000; i++) if (!deflate.write(block)) await new Promise((r) => deflate.once('drain', r))
    await new Promise<void>((r) => deflate.end(r))
    await new Promise((r) => setImmediate(r))
    const data = Buffer.concat(parts)
    const file = rawZip([['[Content_Types].xml', Buffer.from(types()), 0], ['word/document.xml', data, 8, 2000 * 1048576]])
    const before = rss(), start = performance.now()
    expect(await error(file)).toBe('tooLarge')
    console.log(`bomb: ${(file.length / 1048576).toFixed(1)} MB unpacks to 2000 MB, refused in ${Math.round(performance.now() - start)} ms, +${Math.round(rss() - before)} MB memory`)
    // The same with a false size in the directory
    const liar = rawZip([['[Content_Types].xml', Buffer.from(types()), 0], ['word/document.xml', data, 8, 1000]])
    expect(await error(liar)).toBe('damaged')
  })
  it('too many entries', async () => {
    const many = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`x/${i}`, new Uint8Array()]))
    expect(await error(makeDocx(lines(Q), many))).toBe('tooLarge')
  })
  it('very long lines of ignored signs stay fast', async () => {
    const start = performance.now()
    for (const x of ['أ' + 'ـ'.repeat(200_000), 'الإجابة' + '\u200f'.repeat(200_000), ' '.repeat(200_000) + 'x', 'س' + '\u064b'.repeat(200_000)]) {
      const result = await readDocx(makeDocx(t(x)))
      if (result.success) await parseQuestions(result.data)
    }
    expect(performance.now() - start).toBeLessThan(1500)
  })
})

/** A ZIP with chosen sizes in its directory. method 0: stored, 8: deflated */
function rawZip(files: [string, Buffer, number, number?][]): Buffer {
  const out: Buffer[] = [], dir: Buffer[] = []
  let at = 0
  for (const [name, data, method, size = data.length] of files) {
    const n = Buffer.from(name)
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0); common.writeUInt16LE(method, 4)
    common.writeUInt32LE(data.length, 14); common.writeUInt32LE(size, 18); common.writeUInt16LE(n.length, 22)
    const local = Buffer.concat([Buffer.from('504b0304', 'hex'), common, n, data])
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10)
    dir.push(Buffer.concat([Buffer.from('504b0102', 'hex'), Buffer.from([20, 0]), common, tail, n]))
    out.push(local); at += local.length
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22)
  end.write('504b0506', 0, 'hex'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...out, d, end])
}

describe('files of other programs', () => {
  it('macOS textutil (HTML to .docx), with its lists', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'docx-'))
    writeFileSync(path.join(dir, 'a.html'), `<html><head><meta charset="utf-8"></head><body dir="rtl">${`${Q}\n${Q.replace('النية', 'إِنَّمَا ﷺ')}`.split('\n').map((l) => `<p>${l}</p>`).join('')}</body></html>`)
    execFileSync('textutil', ['-convert', 'docx', 'a.html'], { cwd: dir })
    const result = await readDocx(readFileSync(path.join(dir, 'a.docx')))
    if (!result.success) throw new Error(result.error)
    const items = await parseQuestions(result.data)
    expect(items.map((i) => (i.kind === 'question' ? [i.text, i.problems.length, i.correct] : i))).toEqual([['ما حكم النية؟', 0, 1], ['ما حكم إِنَّمَا ﷺ؟', 0, 1]])
    execFileSync('textutil', ['-convert', 'doc', 'a.html'], { cwd: dir })
    expect(await error(readFileSync(path.join(dir, 'a.doc')))).toBe('notDocx')
  })
  it('the npm package docx, with automatic letters', async () => {
    const list = ['سنة', 'فرض', 'مكروهة', 'مباحة'].map((x) => new docx.Paragraph({ text: x, bidirectional: true, numbering: { reference: 'l', level: 0 } }))
    const file = await docx.Packer.toBuffer(new docx.Document({
      numbering: { config: [{ reference: 'l', levels: [{ level: 0, format: 'arabicAbjad' as never, text: '%1)' }] }] },
      sections: [{ children: [new docx.Paragraph('ما حكم النية؟'), ...list, new docx.Paragraph('الإجابة: ب')] }],
    }))
    const result = await readDocx(Buffer.from(file))
    if (!result.success) throw new Error(result.error)
    expect(await parseQuestions(result.data)).toMatchObject([{ problems: [], correct: 1, options: [{ letter: 0 }, { letter: 1 }, { letter: 2 }, { letter: 3 }] }])
  })
})
