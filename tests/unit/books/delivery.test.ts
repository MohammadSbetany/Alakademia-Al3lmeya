import { describe, expect, it } from 'vitest'
import { attachment, downloadName, parseRange } from '@/lib/books/delivery'

const ETAG = '"0b0f7a52-6c1e-4f0a-9d5e-2f6a3c1b7e88"'
const SIZE = 1000

describe('parseRange', () => {
  it.each<[string | null, ReturnType<typeof parseRange>]>([
    [null, null],
    ['bytes=0-99', { start: 0, end: 99 }],
    ['bytes=0-0', { start: 0, end: 0 }],
    ['bytes=600-', { start: 600, end: 999 }],
    ['bytes=999-999', { start: 999, end: 999 }],
    ['bytes=900-5000', { start: 900, end: 999 }],
    ['bytes=-100', { start: 900, end: 999 }],
    ['bytes=-5000', { start: 0, end: 999 }],
    // Behind the end
    ['bytes=1000-', 'unsatisfiable'],
    ['bytes=1000-2000', 'unsatisfiable'],
    ['bytes=-0', 'unsatisfiable'],
    [`bytes=${'9'.repeat(400)}-`, 'unsatisfiable'],
    // Several ranges, another unit, or no range at all: the whole file
    ['bytes=0-1,5-6', null],
    ['bytes=0-1, 5-6', null],
    ['pages=1-2', null],
    ['bytes=-', null],
    ['bytes=', null],
    ['bytes=5-2', null],
    ['bytes=2000-1000', null],
    ['bytes=-5-9', null],
    ['bytes=a-b', null],
    ['bytes=1.5-2', null],
    ['bytes=\u0661-\u0662', null],
    ['', null],
  ])('%j gives %j', (header, expected) => {
    expect(parseRange(header, null, ETAG, SIZE)).toEqual(expected)
  })

  it('gives a part only for the same file (11.6)', () => {
    const part = { start: 600, end: 999 }
    expect(parseRange('bytes=600-', ETAG, ETAG, SIZE)).toEqual(part)
    for (const other of ['"another-file"', `W/${ETAG}`, ETAG.slice(1, -1), 'Sat, 26 Dec 2026 20:00:00 GMT', '']) {
      expect(parseRange('bytes=600-', other, ETAG, SIZE)).toBeNull()
      expect(parseRange('bytes=5000-', other, ETAG, SIZE)).toBeNull()
    }
  })
})

describe('downloadName', () => {
  it('has the title, and the start year when there is one', () => {
    expect(downloadName('كتاب الفقه', null)).toBe('كتاب الفقه.pdf')
    expect(downloadName('كتاب الفقه', '2026-2027')).toBe('كتاب الفقه - 2026-2027.pdf')
  })

  it('has "-" for each character that is not allowed in a file name', () => {
    expect(downloadName('a\\b/c:d*e?f"g<h>i|j', null)).toBe('a-b-c-d-e-f-g-h-i-j.pdf')
    expect(downloadName('../../etc/passwd', null)).toBe('..-..-etc-passwd.pdf')
  })

  // For example U+202E shows "book[U+202E]fdp.exe" as "bookexe.pdf"
  it.each(['\0', '\n', '\r', '\t', '\x7f', '\u200e', '\u200f', '\u202e', '\u2066', '\ufeff', '\u2028', '\ud800'])(
    'has "-" for the character %j',
    (character) => {
      expect(downloadName(`a${character}b`, null)).toBe('a-b.pdf')
    }
  )

  it('keeps tashkeel and other letters', () => {
    expect(downloadName('الفِقْهُ المُيَسَّر (1)', null)).toBe(`${'الفِقْهُ المُيَسَّر (1)'.normalize('NFC')}.pdf`)
  })

  it('has at most 100 characters of the title, and stays below 255 bytes', () => {
    const name = downloadName('ك'.repeat(150), '2026-2027')
    expect(name).toBe(`${'ك'.repeat(100)} - 2026-2027.pdf`)
    expect(Buffer.byteLength(name)).toBeLessThan(255)
    // Never half of a character
    expect(downloadName('😀'.repeat(150), null)).toBe(`${'😀'.repeat(100)}.pdf`)
  })
})

describe('attachment', () => {
  const read = (header: string) => decodeURIComponent(header.split("filename*=UTF-8''")[1])

  it('has the Arabic name in a header of plain characters', () => {
    const header = attachment('كتاب الفقه - 2026-2027.pdf')
    expect(header).toMatch(/^attachment; filename="book\.pdf"; filename\*=UTF-8''[\w.~%-]+$/)
    expect(read(header)).toBe('كتاب الفقه - 2026-2027.pdf')
    expect(new Headers({ 'content-disposition': header }).get('content-disposition')).toBe(header)
  })

  it('has another simple name for a file that is not a book', () => {
    const header = attachment('الفقه - امتحان نصفي - 2026-2027.pdf', 'answers.pdf')
    expect(header).toMatch(/^attachment; filename="answers\.pdf"; filename\*=UTF-8''[\w.~%-]+$/)
    expect(read(header)).toBe('الفقه - امتحان نصفي - 2026-2027.pdf')
  })

  it('cannot be left by a name', () => {
    const name = `a'b(c)*;"d%\r\nx: y.pdf`
    const header = attachment(name)
    expect(header).toMatch(/^attachment; filename="book\.pdf"; filename\*=UTF-8''[\w.~%-]+$/)
    expect(read(header)).toBe(name)
  })
})
