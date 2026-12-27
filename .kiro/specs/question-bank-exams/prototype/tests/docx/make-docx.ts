import { strToU8, zipSync, type Zippable } from 'fflate'

const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"`
export const esc = (t: string) => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
/** As Word writes it, with the usual noise */
export const RPR = '<w:rPr><w:rFonts w:ascii="Traditional Arabic" w:hAnsi="Traditional Arabic" w:cs="Traditional Arabic"/><w:sz w:val="32"/><w:szCs w:val="32"/><w:rtl/><w:lang w:bidi="ar-JO"/></w:rPr>'
export const r = (text: string, rpr = RPR) =>
  `<w:r w:rsidRPr="00B12345">${rpr}${text.split('\n').map((t) => `<w:t xml:space="preserve">${esc(t)}</w:t>`).join('<w:br/>')}</w:r>`
export const p = (inner: string, ppr = '') =>
  `<w:p w14:paraId="1A2B3C4D" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" w:rsidR="00A12345" w:rsidRDefault="00A12345"><w:pPr>${ppr}<w:bidi/><w:rPr><w:sz w:val="32"/><w:rtl/></w:rPr></w:pPr>${inner}</w:p>`
export const t = (text: string) => p(text === '' ? '' : r(text))
export const lines = (text: string) => text.split('\n').map(t).join('')
export const num = (numId: number, level = 0) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`

const level = (i: number, format: string, text: string) =>
  `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl>`
const NUMBERING = `<w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0">${level(0, 'decimal', '%1.')}${level(1, 'arabicAlpha', '%2)')}</w:abstractNum>
<w:abstractNum w:abstractNumId="1">${level(0, 'arabicAbjad', '%1-')}</w:abstractNum>
<w:abstractNum w:abstractNumId="2">${level(0, 'lowerLetter', '%1)')}</w:abstractNum>
<w:abstractNum w:abstractNumId="3">${level(0, 'bullet', '-')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
<w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="3"/></w:num>
<w:num w:numId="5"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:lvl w:ilvl="0"><w:numFmt w:val="arabicAbjad"/></w:lvl></w:lvlOverride></w:num>
</w:numbering>`
const STYLES = `<w:styles ${NS}><w:style w:type="paragraph" w:styleId="Options"><w:pPr>${num(2)}</w:pPr></w:style>
<w:style w:type="character" w:styleId="Important"><w:rPr><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Child"><w:basedOn w:val="Important"/></w:style></w:styles>`
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
export const types = (type = DOCX) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${type}"/></Types>`
export const documentXml = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`

export function makeDocx(body: string, extra: Zippable = {}, document = documentXml(body)): Buffer {
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8(types()),
    '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(STYLES), 'word/numbering.xml': strToU8(NUMBERING),
    'word/header1.xml': strToU8(`<w:hdr ${NS}>${t('رأس الصفحة')}</w:hdr>`),
    'word/comments.xml': strToU8(`<w:comments ${NS}><w:comment w:id="0">${t('تعليق')}</w:comment></w:comments>`),
    ...extra,
  }))
}
