import type { ByteRange } from '@/lib/storage'

/** `null`: the whole file. Several ranges, wrong units and an old If-Range also give the whole file, as RFC 9110 allows */
export function parseRange(header: string | null, ifRange: string | null, etag: string, size: number): ByteRange | null | 'unsatisfiable' {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match || (match[1] === '' && match[2] === '')) return null
  if (ifRange !== null && ifRange !== etag) return null
  const [first, last] = match.slice(1).map((x) => (x === '' ? null : Number(x)))
  const start = first ?? Math.max(size - last!, 0)
  const end = first === null ? size - 1 : Math.min(last ?? size - 1, size - 1)
  if (first !== null && last !== null && last < first) return null
  return start >= size || (first === null && last === 0) ? 'unsatisfiable' : { start, end }
}

// Not allowed on Windows, plus control and direction characters, which could hide the real ending
const FORBIDDEN = /[\\/:*?"<>|\p{Cc}\p{Cf}]/gu

/** 11.2 and 11.3. At most 100 characters of title: 200 bytes, and file systems allow 255 */
export function downloadName(title: string, startYear: string | null): string {
  const clean = [...title.normalize('NFC').replace(FORBIDDEN, '-')].slice(0, 100).join('').trim()
  return `${clean}${startYear ? ` - ${startYear}` : ''}.pdf`
}

/** RFC 6266: the real name in UTF-8, and a simple one for very old programs */
export function attachment(name: string): string {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="book.pdf"; filename*=UTF-8''${encoded}`
}
