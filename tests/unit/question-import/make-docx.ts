import { crc32, deflateRawSync } from 'node:zlib'

// ---------------------------------------------------------------- ZIP

/** A part with chosen data and sizes, also wrong ones. method 0: stored, 8: deflated */
export type RawPart = { name: string; data: Buffer; method: 0 | 8; size: number; crc: number }

export function rawZip(parts: RawPart[]): Buffer {
  const out: Buffer[] = []
  const directory: Buffer[] = []
  let at = 0
  for (const { name, data, method, size, crc } of parts) {
    const n = Buffer.from(name)
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0)
    common.writeUInt16LE(0x800, 2) // Names are UTF-8
    common.writeUInt16LE(method, 4)
    common.writeUInt32LE(crc, 10)
    common.writeUInt32LE(data.length, 14)
    common.writeUInt32LE(size, 18)
    common.writeUInt16LE(n.length, 22)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(at, 10)
    directory.push(Buffer.concat([Buffer.from('504b01021400', 'hex'), common, tail, n]))
    out.push(Buffer.from('504b0304', 'hex'), common, n, data)
    at += 30 + n.length + data.length
  }
  const all = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.write('504b0506', 0, 'hex')
  end.writeUInt16LE(parts.length, 8)
  end.writeUInt16LE(parts.length, 10)
  end.writeUInt32LE(all.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...out, all, end])
}

export type Parts = Record<string, string | Buffer>
export const part = (name: string, content: string | Buffer): RawPart => {
  const data = Buffer.from(content)
  return { name, data: deflateRawSync(data), method: 8, size: data.length, crc: crc32(data) }
}
export const zip = (parts: Parts): Buffer => rawZip(Object.entries(parts).map(([name, content]) => part(name, content)))

// ---------------------------------------------------------------- Word

export const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"`
const esc = (t: string) => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
/** As Word writes it, with the usual noise */
const RPR = '<w:rPr><w:rFonts w:ascii="Traditional Arabic" w:hAnsi="Traditional Arabic" w:cs="Traditional Arabic"/><w:sz w:val="32"/><w:szCs w:val="32"/><w:rtl/><w:lang w:bidi="ar-JO"/></w:rPr>'
/** A run */
export const r = (text: string, rpr = RPR) =>
  `<w:r w:rsidRPr="00B12345">${rpr}${text.split('\n').map((t) => `<w:t xml:space="preserve">${esc(t)}</w:t>`).join('<w:br/>')}</w:r>`
/** A paragraph */
export const p = (inner: string, ppr = '') =>
  `<w:p w14:paraId="1A2B3C4D" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" w:rsidR="00A12345" w:rsidRDefault="00A12345"><w:pPr>${ppr}<w:bidi/><w:rPr><w:sz w:val="32"/><w:rtl/></w:rPr></w:pPr>${inner}</w:p>`
export const t = (text: string) => p(text === '' ? '' : r(text))
/** One paragraph for each line */
export const lines = (text: string) => text.split('\n').map(t).join('')
export const num = (numId: number, level = 0) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`

export const level = (i: number, format: string, text: string) =>
  `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl>`
/** List 1: numbers, with Arabic letters in level 1. 2: abjad letters. 3: a, b, c. 4: bullets. 5: 3 with an override */
export const NUMBERING = `<w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0">${level(0, 'decimal', '%1.')}${level(1, 'arabicAlpha', '%2)')}</w:abstractNum>
<w:abstractNum w:abstractNumId="1">${level(0, 'arabicAbjad', '%1-')}</w:abstractNum>
<w:abstractNum w:abstractNumId="2">${level(0, 'lowerLetter', '%1)')}</w:abstractNum>
<w:abstractNum w:abstractNumId="3">${level(0, 'bullet', '-')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
<w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="3"/></w:num>
<w:num w:numId="5"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:lvl w:ilvl="0"><w:numFmt w:val="arabicAbjad"/></w:lvl></w:lvlOverride></w:num>
</w:numbering>`
export const STYLES = `<w:styles ${NS}><w:style w:type="paragraph" w:styleId="Options"><w:pPr>${num(2)}</w:pPr></w:style>
<w:style w:type="character" w:styleId="Important"><w:rPr><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Child"><w:basedOn w:val="Important"/></w:style></w:styles>`

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
export const types = (type = DOCX, more = '') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${type}"/>${more}</Types>`
export const documentXml = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`

export const docxParts = (body: string): Parts => ({
  '[Content_Types].xml': types(),
  '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
  'word/document.xml': documentXml(body),
  'word/styles.xml': STYLES,
  'word/numbering.xml': NUMBERING,
  'word/header1.xml': `<w:hdr ${NS}>${t('رأس الصفحة')}</w:hdr>`,
  'word/comments.xml': `<w:comments ${NS}><w:comment w:id="0">${t('تعليق')}</w:comment></w:comments>`,
})
export const makeDocx = (body: string, extra: Parts = {}): Buffer => zip({ ...docxParts(body), ...extra })

export const Q = 'ما حكم النية؟\nأ) سنة\nب) فرض\nج) مكروهة\nد) مباحة\nالإجابة: ب\nالصعوبة: سهل'
