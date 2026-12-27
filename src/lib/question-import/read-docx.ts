import { crc32 } from 'node:zlib'
import { SaxesParser, type SaxesTagNS } from 'saxes'
import yauzl, { type Entry, type ZipFile } from 'yauzl'

/** One line as the reader of the file sees it: a paragraph, or a part of it between two line breaks */
export type Line = {
  text: string
  /** Automatic numbering of Word on this line. 'letter': Arabic letters. 'otherLetter': a, b, c or i, ii, iii */
  auto: 'letter' | 'otherLetter' | 'number' | null
  /** A table, image, text box or equation is here */
  object: boolean
  /** Characters that need a symbol font */
  unreadable: boolean
  /** Underlined or highlighted words */
  marked: boolean
  /** A footnote or hidden text belongs to this line */
  sideText: boolean
}
export type DocxError = 'notDocx' | 'tooLarge' | 'password' | 'damaged'
export type DocxResult = { success: true; data: Line[] } | { success: false; error: DocxError }

export const MAX_FILE_BYTES = 10 * 1024 * 1024
/** 5,000 questions as Word writes them need about 20 to 50 MB. See the measurements in the design */
const MAX_UNPACKED_BYTES = 120 * 1024 * 1024
const MAX_ENTRIES = 10_000
const MAX_DEPTH = 200
const MAX_TAGS = 6_000_000
const MAX_LINES = 200_000
/** Far more than a question may have, and small enough that no step after this one gets slow */
const MAX_LINE_LENGTH = 1_000_000
/** Styles, and lists. Word itself stops at about 4,000 styles */
const MAX_DEFINITIONS = 50_000

class Refuse extends Error {
  constructor(readonly code: DocxError) { super(code) }
}

const W = ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']
const MATH = ['http://schemas.openxmlformats.org/officeDocument/2006/math', 'http://purl.oclc.org/ooxml/officeDocument/math']
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'

// ---------------------------------------------------------------- ZIP

/** Unpacks one part at a time in pieces, counts the real bytes, and never trusts the sizes in the file */
class Package {
  private unpacked = 0
  private constructor(private zip: ZipFile, private entries: Map<string, Entry>) {}

  static async open(file: Buffer): Promise<Package> {
    const zip = await yauzl.fromBufferPromise(file, { lazyEntries: true })
    if (zip.entryCount > MAX_ENTRIES) throw new Refuse('tooLarge')
    const entries = new Map<string, Entry>()
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName.toLowerCase()
      if (entry.isEncrypted()) throw new Refuse('password')
      if (entries.has(name)) throw new Refuse('damaged') // Two parts with one name: programs disagree which one counts
      entries.set(name, entry)
    }
    return new Package(zip, entries)
  }

  has(name: string) { return this.entries.has(name.toLowerCase()) }

  async *read(name: string): AsyncGenerator<Buffer> {
    const entry = this.entries.get(name.toLowerCase())
    if (!entry) throw new Refuse('damaged')
    const stream = await this.zip.openReadStreamPromise(entry)
    let sum = 0
    for await (const piece of stream as AsyncIterable<Buffer>) {
      this.unpacked += piece.length
      if (this.unpacked > MAX_UNPACKED_BYTES) throw new Refuse('tooLarge') // Leaving the loop closes the stream
      sum = crc32(piece, sum)
      yield piece
    }
    // yauzl does not check it. Without this, a damaged file could give another text
    if (sum !== entry.crc32) throw new Refuse('damaged')
  }
}

// ---------------------------------------------------------------- XML

type Tag = { name: string; ns: string; get: (attribute: string) => string | undefined }
type Handler = { open: (tag: Tag, selfClosing: boolean) => void; close: (tag: Tag) => void; text?: (text: string) => void }

async function parseXml(pieces: AsyncIterable<Buffer>, handler: Handler): Promise<void> {
  const parser = new SaxesParser({ xmlns: true, position: false })
  const open: Tag[] = []
  let tags = 0
  parser.on('error', () => { throw new Refuse('damaged') })
  // Word never writes one. Without it there are no own entities, so no entity attack
  parser.on('doctype', () => { throw new Refuse('damaged') })
  parser.on('opentag', (node: SaxesTagNS) => {
    const tag: Tag = {
      name: node.local, ns: node.uri, get: (a) => Object.values(node.attributes).find((v) => v.local === a)?.value,
    }
    if (++tags > MAX_TAGS) throw new Refuse('tooLarge')
    if (open.push(tag) > MAX_DEPTH) throw new Refuse('damaged')
    handler.open(tag, node.isSelfClosing)
  })
  parser.on('closetag', () => handler.close(open.pop()!))
  if (handler.text) { parser.on('text', handler.text); parser.on('cdata', handler.text) }
  let decoder: TextDecoder | null = null
  for await (const piece of pieces) {
    if (!decoder) {
      const utf16 = piece[0] === 0xff && piece[1] === 0xfe ? 'utf-16le' : piece[0] === 0xfe && piece[1] === 0xff ? 'utf-16be' : 'utf-8'
      decoder = new TextDecoder(utf16, { fatal: true })
    }
    parser.write(decoder.decode(piece, { stream: true }))
  }
  parser.write(decoder?.decode() ?? '')
  parser.close()
}

const isW = (tag: Tag) => W.includes(tag.ns)
/** <w:b/> and <w:b w:val="1"/> are on, <w:b w:val="0"/> is off */
const isOn = (tag: Tag) => !['0', 'false', 'off', 'none', 'nil', 'clear'].includes(tag.get('val') ?? '1')

// ---------------------------------------------------------------- Styles and numbering

type RunLook = { marked?: boolean; hidden?: boolean; latinSymbol?: boolean; arabicSymbol?: boolean }
type Style = RunLook & { basedOn?: string; numId?: string; level?: string }

/** Fonts in which a letter code shows another sign. The text would be nonsense without the font */
const SYMBOL_FONT = /^(symbol|wingdings|webdings|zapf ?dingbats|marlett|qcf|hqpb|aga (arabesque|islamic)|islamic phrases)/i

function readLook(look: RunLook, tag: Tag) {
  if (tag.name === 'u' || tag.name === 'highlight') look.marked = isOn(tag)
  else if (tag.name === 'vanish') look.hidden = isOn(tag)
  else if (tag.name === 'rFonts') {
    const symbol = (...names: string[]) => {
      const fonts = names.map((n) => tag.get(n)).filter((f) => f !== undefined)
      return fonts.length === 0 ? undefined : fonts.some((f) => SYMBOL_FONT.test(f))
    }
    look.latinSymbol = symbol('ascii', 'hAnsi') ?? look.latinSymbol
    look.arabicSymbol = symbol('cs', 'hAnsi') ?? look.arabicSymbol
  }
}

async function readStyles(pieces: AsyncIterable<Buffer>): Promise<Map<string, Style>> {
  const styles = new Map<string, Style>()
  let style: Style | null = null
  await parseXml(pieces, {
    open(tag) {
      if (!isW(tag)) return
      if (tag.name === 'style') {
        styles.set(tag.get('styleId') ?? '', (style = {}))
        if (styles.size > MAX_DEFINITIONS) throw new Refuse('tooLarge')
      }
      else if (!style) return
      else if (tag.name === 'basedOn') style.basedOn = tag.get('val')
      else if (tag.name === 'numId') style.numId = tag.get('val')
      else if (tag.name === 'ilvl') style.level = tag.get('val')
      else readLook(style, tag)
    },
    close(tag) { if (isW(tag) && tag.name === 'style') style = null },
  })
  const resolve = (id: string, depth = 0): Style => {
    const own = styles.get(id)
    if (!own || depth > 20) return {}
    const defined = Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined))
    return { ...(own.basedOn ? resolve(own.basedOn, depth + 1) : {}), ...defined }
  }
  return new Map([...styles.keys()].map((id) => [id, resolve(id)]))
}

/** The kind of numbering of a list and level */
type Numbering = (numId: string, level: string) => Line['auto']

async function readNumbering(pieces: AsyncIterable<Buffer>): Promise<Numbering> {
  const abstract = new Map<string, Map<string, Line['auto']>>()
  const links = new Map<string, string>()
  const overrides = new Map<string, Line['auto']>()
  let levels: Map<string, Line['auto']> | null = null
  let num = '', level = ''
  const kind = (format: string): Line['auto'] => {
    if (format === 'arabicAlpha' || format === 'arabicAbjad') return 'letter'
    if (/letter|roman|alpha/i.test(format)) return 'otherLetter'
    return format === 'none' ? null : 'number' // Also bullets: they are only a sign before the line
  }
  await parseXml(pieces, {
    open(tag) {
      if (!isW(tag)) return
      if (tag.name === 'abstractNum') abstract.set(tag.get('abstractNumId') ?? '', (levels = new Map()))
      else if (tag.name === 'num') { num = tag.get('numId') ?? ''; levels = null }
      else if (tag.name === 'abstractNumId') links.set(num, tag.get('val') ?? '')
      else if (tag.name === 'lvl' || tag.name === 'lvlOverride') level = tag.get('ilvl') ?? '0'
      if (abstract.size + links.size > MAX_DEFINITIONS) throw new Refuse('tooLarge')
      if (tag.name === 'numFmt') {
        const found = kind(tag.get('val') ?? '')
        if (levels) levels.set(level, found)
        else overrides.set(`${num}:${level}`, found)
      }
    },
    close() {},
  })
  return (id, l) => overrides.get(`${id}:${l}`) ?? abstract.get(links.get(id) ?? '')?.get(l) ?? null
}

// ---------------------------------------------------------------- Document

/** Parts whose content is not text of the document, or was deleted with tracked changes */
const SKIP = new Set(['del', 'moveFrom', 'instrText', 'delInstrText', 'rt', 'pPrChange', 'rPrChange', 'sectPr', 'tblPr'])
const OBJECTS = new Set(['tbl', 'drawing', 'pict', 'object', 'txbxContent'])
const UNREADABLE = /[\uE000-\uF8FF\uFFFD]|[\u{F0000}-\u{10FFFD}]/u

async function readDocument(
  pieces: AsyncIterable<Buffer>, styles: Map<string, Style>, numbering: Numbering
): Promise<Line[]> {
  const lines: Line[] = []
  const empty = (): Line => ({ text: '', auto: null, object: false, unreadable: false, marked: false, sideText: false })
  let line = empty()
  let skip = 0 // How many open tags we are inside something that is not read
  let paragraph: Style | null = null
  let paragraphMarkDeleted = false
  let inParagraphLook = false // <w:pPr><w:rPr>: the look of the paragraph mark, not of text
  let run: RunLook | null = null
  let inText = false
  let sawBody = false

  const endLine = () => {
    if (lines.push(line) > MAX_LINES) throw new Refuse('tooLarge')
    line = empty()
  }
  const add = (text: string) => {
    if (!paragraph || !text) return
    if (run?.hidden) { line.sideText = true; return }
    line.text += text
    if (line.text.length > MAX_LINE_LENGTH) throw new Refuse('tooLarge')
    if (UNREADABLE.test(text) || (run?.latinSymbol && /[!-~]/.test(text)) || (run?.arabicSymbol && /[^\s!-~]/.test(text))) {
      line.unreadable = true
    }
    if (run?.marked && /\S/.test(text)) line.marked = true
  }

  await parseXml(pieces, {
    open(tag) {
      if (skip > 0) { skip += 1; return }
      if (!sawBody) { sawBody = isW(tag) && tag.name === 'body'; return } // A page background is no part of a question
      if (MATH.includes(tag.ns)) { line.object = true; skip = 1; return }
      if (tag.ns === MC && tag.name === 'Fallback') { skip = 1; return }
      if (!isW(tag)) return
      if (inParagraphLook && (tag.name === 'del' || tag.name === 'moveFrom')) { paragraphMarkDeleted = true; return }
      if (OBJECTS.has(tag.name)) {
        line.object = true
        skip = 1
        if (tag.name === 'tbl') endLine()
        return
      }
      if (SKIP.has(tag.name)) { skip = 1; return }
      switch (tag.name) {
        case 'p': paragraph = {}; paragraphMarkDeleted = false; break
        case 'pStyle': if (paragraph) paragraph = { ...styles.get(tag.get('val') ?? '') }; break
        case 'numId': if (paragraph) paragraph.numId = tag.get('val'); break
        case 'ilvl': if (paragraph) paragraph.level = tag.get('val'); break
        case 'r': {
          const { marked, hidden, latinSymbol, arabicSymbol } = paragraph ?? {}
          run = { marked, hidden, latinSymbol, arabicSymbol }
          break
        }
        case 'rPr': inParagraphLook = !run; break
        case 'rStyle': if (run) Object.assign(run, styles.get(tag.get('val') ?? '')); break
        case 't': inText = true; break
        case 'tab': case 'ptab': if (run) add('\t'); break // Outside of a run it is a tab stop
        case 'br': if ((tag.get('type') ?? 'textWrapping') === 'textWrapping') lineBreak(); break
        case 'cr': lineBreak(); break
        case 'noBreakHyphen': add('\u2011'); break
        case 'sym': line.unreadable = true; break
        case 'footnoteReference': case 'endnoteReference': line.sideText = true; break
        default: if (run) readLook(run, tag)
      }
    },
    close(tag) {
      if (skip > 0) { skip -= 1; return }
      if (!isW(tag)) return
      if (tag.name === 't') inText = false
      else if (tag.name === 'r') run = null
      else if (tag.name === 'rPr') inParagraphLook = false
      else if (tag.name === 'pPr') setNumber()
      else if (tag.name === 'p') {
        // A deleted paragraph mark joins this paragraph with the next one
        if (!paragraphMarkDeleted) endLine()
        paragraph = null
      }
    },
    text(text) { if (inText && skip === 0) add(text) },
  })

  function setNumber() {
    const { numId, level } = paragraph ?? {}
    if (numId && numId !== '0' && !line.text) line.auto = numbering(numId, level ?? '0')
  }
  /** Only the first line of a paragraph has the number */
  function lineBreak() { if (paragraph) endLine() }

  if (!sawBody) throw new Refuse('damaged')
  if (line.text || line.object) endLine()
  return lines
}

// ---------------------------------------------------------------- File

const startsWith = (file: Buffer, ...bytes: number[]) => bytes.every((b, i) => file[i] === b)

export async function readDocx(file: Buffer): Promise<DocxResult> {
  try {
    if (file.length > MAX_FILE_BYTES) throw new Refuse('tooLarge')
    if (file.length === 0) throw new Refuse('damaged')
    // The old container of Office: a .doc, or a .docx with a password
    if (startsWith(file, 0xd0, 0xcf, 0x11, 0xe0)) {
      throw new Refuse(file.includes(Buffer.from('EncryptedPackage', 'utf16le')) ? 'password' : 'notDocx')
    }
    if (!startsWith(file, 0x50, 0x4b)) throw new Refuse('notDocx')
    const zip = await Package.open(file)
    if (!zip.has('[Content_Types].xml')) throw new Refuse('notDocx')

    let main = ''
    await parseXml(zip.read('[Content_Types].xml'), {
      open(tag) { if (tag.get('ContentType') === DOCX_TYPE) main ||= (tag.get('PartName') ?? '').replace(/^\//, '') },
      close() {},
    })
    if (!main) throw new Refuse('notDocx') // Excel, PowerPoint, .docm, .dotx
    const beside = (name: string) => main.replace(/[^/]*$/, name)
    const styles = zip.has(beside('styles.xml')) ? await readStyles(zip.read(beside('styles.xml'))) : new Map()
    const numbering = zip.has(beside('numbering.xml')) ? await readNumbering(zip.read(beside('numbering.xml'))) : () => null
    return { success: true, data: await readDocument(zip.read(main), styles, numbering) }
  } catch (error) {
    // yauzl, zlib and TextDecoder throw their own errors for broken data. None of them is a fault of the site
    return { success: false, error: error instanceof Refuse ? error.code : 'damaged' }
  }
}
