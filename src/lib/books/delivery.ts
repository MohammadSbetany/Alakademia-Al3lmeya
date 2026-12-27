import type { ByteRange } from '@/lib/storage'

/**
 * What a download request asks for. Null: the whole file, also for several ranges, an unknown unit and an old
 * If-Range, as RFC 9110 allows. So parts of two files are never joined (11.6).
 */
export function parseRange(
  range: string | null,
  ifRange: string | null,
  etag: string,
  size: number
): ByteRange | null | 'unsatisfiable' {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range ?? '') ?? []
  if (!first && !last) return null
  if (ifRange !== null && ifRange !== etag) return null
  // `-500`: the last 500 bytes
  if (!first) return Number(last) === 0 ? 'unsatisfiable' : { start: Math.max(size - Number(last), 0), end: size - 1 }

  const start = Number(first)
  const end = last ? Number(last) : Infinity
  if (end < start) return null
  return start >= size ? 'unsatisfiable' : { start, end: Math.min(end, size - 1) }
}

// Not allowed on Windows, plus control and direction characters and line ends, which could hide the real ending.
// Half characters (Cs) cannot be written in a header
const FORBIDDEN = /[\\/:*?"<>|\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu
// About 200 bytes in Arabic. File systems allow 255
const MAX_NAME_LENGTH = 100

/** 11.2 and 11.3. `years` is the start year of the edition, for example 2026-2027 */
export function downloadName(title: string, years: string | null): string {
  const clean = [...title.normalize('NFC').replace(FORBIDDEN, '-')].slice(0, MAX_NAME_LENGTH).join('').trim()
  return `${clean}${years ? ` - ${years}` : ''}.pdf`
}

/** The header Content-Disposition of RFC 6266: the real name in UTF-8, and a simple one for very old programs */
export function attachment(name: string, simpleName = 'book.pdf'): string {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${simpleName}"; filename*=UTF-8''${encoded}`
}
