import { createServer } from 'node:http'
import { crc32, createDeflateRaw } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { MAX_FILE_BYTES, readDocx } from '@/lib/question-import/read-docx'
import { documentXml, docxParts, lines, makeDocx, NS, p, part, Q, r, rawZip, t, types, zip, type RawPart } from './make-docx'

const outcome = async (file: Buffer) => {
  const result = await readDocx(file)
  return result.success ? 'read' : result.error
}
const good = makeDocx(lines(Q))
const withDocument = (xml: string | Buffer) => makeDocx('', { 'word/document.xml': xml })
const seconds = async (work: () => Promise<unknown>) => {
  const start = performance.now()
  await work()
  return (performance.now() - start) / 1000
}

describe('files that are refused', () => {
  const ole = (stream: string) => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.from(stream, 'utf16le')])
  const main = (type: string) => makeDocx(lines(Q), { '[Content_Types].xml': types(type) })
  it('reads a good file', async () => expect(await outcome(good)).toBe('read'))
  it.each<[string, string, Buffer]>([
    ['empty', 'damaged', Buffer.alloc(0)],
    ['a text', 'notDocx', Buffer.from('ما حكم النية؟')],
    ['a PDF', 'notDocx', Buffer.from('%PDF-1.7')],
    ['RTF, renamed', 'notDocx', Buffer.from('{\\rtf1\\ansi')],
    ['a web page, renamed', 'notDocx', Buffer.from('<html xmlns:w="urn:schemas-microsoft-com:office:word">')],
    ['an old .doc, renamed', 'notDocx', ole('WordDocument')],
    ['a password', 'password', ole('EncryptedPackage')],
    ['.docm', 'notDocx', main('application/vnd.ms-word.document.macroEnabled.main+xml')],
    ['.dotx', 'notDocx', main('application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml')],
    ['Excel', 'notDocx', zip({ '[Content_Types].xml': types('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml') })],
    ['a plain ZIP', 'notDocx', zip({ 'a.txt': 'x' })],
    ['an empty ZIP', 'notDocx', rawZip([])],
    ['OpenDocument', 'notDocx', zip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': '<x/>' })],
    ['cut at the end', 'damaged', good.subarray(0, good.length - 40)],
    ['cut in the middle', 'damaged', good.subarray(0, 700)],
    ['more than 10 MB', 'tooLarge', Buffer.concat([good, Buffer.alloc(MAX_FILE_BYTES)])],
    ['broken XML', 'damaged', withDocument(documentXml(lines(Q)).replace('</w:body>', ''))],
    ['wrong UTF-8', 'damaged', withDocument(Buffer.concat([Buffer.from(documentXml('').slice(0, -30)), Buffer.from([0xc3, 0x28])]))],
    ['no main part', 'damaged', zip({ '[Content_Types].xml': types() })],
    ['no body', 'damaged', withDocument(`<w:document ${NS}/>`)],
    ['5,000 levels', 'damaged', makeDocx('<w:ins>'.repeat(5000) + '</w:ins>'.repeat(5000))],
    ['two parts with one name', 'damaged', makeDocx(lines(Q), { 'WORD/DOCUMENT.XML': documentXml('') })],
    ['a path out of the folder', 'damaged', makeDocx(lines(Q), { '../../../etc/passwd': 'x' })],
    ['an absolute path', 'damaged', makeDocx(lines(Q), { '/etc/passwd': 'x' })],
    ['half a surrogate', 'damaged', withDocument(documentXml(t('X')).replace('X', '&#xD83D;'))],
    ['U+0000', 'damaged', withDocument(documentXml(t('X')).replace('X', '&#0;'))],
  ])('%s: %s', async (_, expected, file) => expect(await outcome(file)).toBe(expected))

  it('a part with a ZIP password', async () => {
    const file = Buffer.from(good)
    const entry = file.indexOf(Buffer.from('504b0102', 'hex'))
    file[entry + 8] |= 1
    expect(await outcome(file)).toBe('password')
  })
  it('exactly 10 MB is allowed, one byte more is not', async () => {
    const parts = Object.entries(docxParts(lines(Q))).map(([name, content]) => part(name, content))
    const filled = (length: number) => rawZip([...parts, { name: 'x', data: Buffer.alloc(length), method: 0, size: length, crc: 0 }])
    const space = MAX_FILE_BYTES - filled(0).length
    expect(await outcome(filled(space))).toBe('read')
    expect(await outcome(filled(space + 1))).toBe('tooLarge')
  })
})

describe('damaged files', () => {
  const expected = readDocx(good)
  it('1,500 changed files never throw and never give another text', { timeout: 60_000 }, async () => {
    let seed = 7
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let i = 0; i < 1500; i++) {
      const copy = Buffer.from(good)
      for (let j = 0; j < 3; j++) copy[next(copy.length)] = next(256)
      const result = await readDocx(copy)
      if (result.success) expect(result).toEqual(await expected)
      else expect(['damaged', 'notDocx', 'password', 'tooLarge']).toContain(result.error)
    }
  })
  it('one changed letter in a part without compression is found', async () => {
    const parts = Object.entries(docxParts(lines(Q))).map(([name, content]): RawPart => {
      const data = Buffer.from(content)
      return { ...part(name, content), data, method: 0 }
    })
    const file = rawZip(parts)
    expect(await outcome(file)).toBe('read')
    const at = file.indexOf('سنة')
    file.write('ص', at)
    expect(await outcome(file)).toBe('damaged')
  })
})

describe('XML attacks', () => {
  const attack = (dtd: string, text: string) =>
    withDocument(documentXml(t('X')).replace('<w:document', `${dtd}<w:document`).replace('X', text))
  it.each([
    ['many entities', '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;">]>', '&c;'],
    ['a local file', '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]>', '&a;'],
    ['a harmless DOCTYPE', '<!DOCTYPE x>', 'y'],
    ['an unknown entity', '', '&a;'],
  ])('%s', async (_, dtd, text) => expect(await outcome(attack(dtd, text))).toBe('damaged'))
  it('is refused in every part that is read', async () => {
    for (const name of ['[Content_Types].xml', 'word/styles.xml', 'word/numbering.xml']) {
      const content = String(docxParts('')[name]).replace(/<(Types|w:styles|w:numbering)/, '<!DOCTYPE x [<!ENTITY a "a">]><$1')
      expect(await outcome(makeDocx(lines(Q), { [name]: content }))).toBe('damaged')
    }
  })
  it('loads nothing that the file links to (6.3)', async () => {
    let requests = 0
    const server = createServer((_, response) => { requests += 1; response.end('x') })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    const link = (type: string) => `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${url}/${type}" TargetMode="External"/>`
    const field = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>INCLUDETEXT "${url}/field"</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`
    const file = makeDocx(`${lines(Q)}${p(field)}<w:altChunk r:id="rId1"/>`, {
      'word/_rels/document.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${['attachedTemplate', 'image', 'aFChunk'].map(link).join('')}</Relationships>`,
    })
    expect(await outcome(file)).toBe('read')
    expect(await outcome(attack(`<!DOCTYPE x SYSTEM "${url}/x.dtd">`, 'y'))).toBe('damaged')
    await new Promise<void>((resolve) => server.close(() => resolve()))
    expect(requests).toBe(0)
  })
})

/** Deflated data that repeats itself, made as a stream, so the test needs no memory */
async function repeated(before: string, block: string, times: number, after: string) {
  const deflate = createDeflateRaw({ level: 1 })
  const parts: Buffer[] = []
  deflate.on('data', (d: Buffer) => parts.push(d))
  const end = new Promise((resolve) => deflate.on('end', resolve))
  const big = Buffer.from(block)
  let crc = crc32(before)
  deflate.write(before)
  for (let i = 0; i < times; i++) {
    crc = crc32(big, crc)
    if (!deflate.write(big)) await new Promise((resolve) => deflate.once('drain', resolve))
  }
  deflate.end(after)
  await end
  return { data: Buffer.concat(parts), crc: crc32(after, crc), size: Buffer.byteLength(before + after) + big.length * times }
}
const [HEAD, TAIL] = documentXml('|').split('|')
const bomb = async (before: string, block: string, times: number, after: string, size?: number) => {
  const made = await repeated(HEAD + before, block, times, after + TAIL)
  return rawZip([part('[Content_Types].xml', types()), { name: 'word/document.xml', method: 8, ...made, size: size ?? made.size }])
}

describe('files that want time or memory', { timeout: 60_000 }, () => {
  it('a small file that unpacks to 400 MB', async () => {
    const file = await bomb('<w:p><w:r><w:rPr a="', 'a'.repeat(1 << 20), 400, '"/></w:rPr></w:r></w:p>')
    expect(file.length).toBeLessThan(MAX_FILE_BYTES)
    const before = process.memoryUsage().rss
    expect(await seconds(async () => expect(await outcome(file)).toBe('tooLarge'))).toBeLessThan(5)
    expect(process.memoryUsage().rss - before).toBeLessThan(300 * (1 << 20))
  })
  it('the same with a small size in the directory', async () =>
    expect(await outcome(await bomb('<w:p><w:r><w:t>', 'a'.repeat(1 << 20), 100, '</w:t></w:r></w:p>', 1000))).toBe('damaged'))
  it.each([
    ['one endless line', '<w:p><w:r><w:t>', 'ا'.repeat(1 << 19), '</w:t></w:r></w:p>'],
    ['many small runs in one line', '<w:p>', '<w:r><w:t>ا</w:t></w:r>'.repeat(1 << 15), '</w:p>'],
    ['very many tags', '<w:p>', '<w:b/>'.repeat(1 << 17), '</w:p>'],
    ['very many lines', '', '<w:p/>'.repeat(1 << 17), ''],
    ['very many line breaks', '<w:p><w:r>', '<w:br/>'.repeat(1 << 17), '</w:r></w:p>'],
  ])('%s', async (_, before, block, after) => {
    const file = await bomb(before, block, 100, after)
    expect(await seconds(async () => expect(await outcome(file)).toBe('tooLarge'))).toBeLessThan(15)
  })
  it('too many parts', async () => {
    const many = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`x/${i}`, '']))
    expect(await outcome(makeDocx(lines(Q), many))).toBe('tooLarge')
  })
  it('very many attributes', async () => {
    const attributes = Array.from({ length: 300_000 }, (_, i) => `a${i}="1"`).join(' ')
    const file = makeDocx(`<w:p><w:pPr><w:pStyle ${attributes}/></w:pPr></w:p>${lines(Q)}`)
    expect(await seconds(() => readDocx(file))).toBeLessThan(5)
  })
  it('very many styles, lists and levels', async () => {
    const style = (i: number) => `<w:style w:type="paragraph" w:styleId="s${i}"><w:basedOn w:val="s${i + 1}"/></w:style>`
    const list = (n: number) => Array.from({ length: n }, (_, i) => `<w:num w:numId="${i}"><w:abstractNumId w:val="0"/></w:num>`).join('')
    const levels = Array.from({ length: 40_000 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:numFmt w:val="decimal"/></w:lvl>`).join('')
    const styles = (n: number) => `<w:styles ${NS}>${Array.from({ length: n }, (_, i) => style(i)).join('')}</w:styles>`
    const numbering = (n: number) => `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0">${levels}</w:abstractNum>${list(n)}</w:numbering>`
    expect(await seconds(async () => {
      expect(await outcome(makeDocx(lines(Q), { 'word/styles.xml': styles(40_000), 'word/numbering.xml': numbering(40_000) }))).toBe('read')
      expect(await outcome(makeDocx(lines(Q), { 'word/styles.xml': styles(60_000) }))).toBe('tooLarge')
      expect(await outcome(makeDocx(lines(Q), { 'word/numbering.xml': numbering(60_000) }))).toBe('tooLarge')
    })).toBeLessThan(10)
  })
  it('styles that are based on each other', async () => {
    const style = (id: string, on: string) => `<w:style w:type="paragraph" w:styleId="${id}"><w:basedOn w:val="${on}"/></w:style>`
    const body = p(r('ما حكم النية؟'), '<w:pStyle w:val="A"/>') + lines(Q.split('\n').slice(1).join('\n'))
    expect(await outcome(makeDocx(body, { 'word/styles.xml': `<w:styles ${NS}>${style('A', 'B')}${style('B', 'A')}</w:styles>` }))).toBe('read')
  })
})
