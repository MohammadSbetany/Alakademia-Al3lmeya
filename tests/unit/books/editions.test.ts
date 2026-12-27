import { describe, expect, it } from 'vitest'
import { bookVersion, editionFor, type Edition } from '@/lib/books/editions'
import { originalKey, pageKey } from '@/lib/books/keys'
import { MAX_FILE_BYTES, megabytes } from '@/lib/books/form-rules'
import { fillText, messages } from '@/lib/i18n'

const edition = (id: string, start: number | null, over: Partial<Edition> = {}): Edition => ({
  id,
  title: null,
  startYear: start === null ? null : { id: `year-${start}`, startDate: `${start}-09-01`, endDate: `${start + 1}-06-30` },
  hiddenAt: null,
  currentFileId: `file-${id}`,
  ...over,
})

describe('editionFor', () => {
  const editions = [edition('c', 2028), edition('a', null), edition('b', 2025)]
  const idFor = (year: number, from = editions) => editionFor(from, `${year}-09-01`)?.id

  it.each([
    [2000, 'a'],
    [2024, 'a'],
    [2025, 'b'], // The same year
    [2026, 'b'], // A gap
    [2027, 'b'],
    [2028, 'c'],
    [2099, 'c'],
  ])('gives a class of %i the edition %s', (year, id) => {
    expect(idFor(year)).toBe(id)
    expect(idFor(year, [...editions].reverse())).toBe(id)
  })

  it('gives nothing without a book, or when every edition starts later', () => {
    expect(idFor(2030, [])).toBeUndefined()
    expect(idFor(2024, [edition('b', 2025)])).toBeUndefined()
  })

  // 4.13: not another edition instead
  it('also gives a hidden edition', () => {
    expect(idFor(2025, [edition('a', null), edition('b', 2025, { hiddenAt: new Date() })])).toBe('b')
  })

  it('does not change the list', () => {
    const before = [...editions]
    idFor(2026)
    expect(editions).toEqual(before)
  })
})

describe('bookVersion', () => {
  const editions = [edition('a', null), edition('b', 2025)]
  const version = bookVersion(editions)

  it('is the same for the same facts in any order', () => {
    expect(version).toMatch(/^[0-9a-f]{64}$/)
    expect(bookVersion([edition('b', 2025), edition('a', null)])).toBe(version)
  })

  it('changes with each fact', () => {
    const others = [
      [],
      [edition('a', null)],
      [...editions, edition('c', 2026)],
      [edition('a', null), edition('x', 2025, { currentFileId: 'file-b' })],
      [edition('a', null), edition('b', 2026)],
      [edition('a', null), edition('b', 2025, { title: 'title' })],
      [edition('a', null, { title: 'title' }), edition('b', 2025)],
      [edition('a', null), edition('b', 2025, { hiddenAt: new Date() })],
      [edition('a', null), edition('b', 2025, { currentFileId: 'other' })],
    ]
    const versions = [version, ...others.map(bookVersion)]
    expect(new Set(versions).size).toBe(others.length + 1)
  })

  it('does not depend on the moment when an edition was hidden', () => {
    const hidden = (at: number) => bookVersion([edition('a', null, { hiddenAt: new Date(at) })])
    expect(hidden(1)).toBe(hidden(2))
  })
})

describe('storage keys', () => {
  const id = '0b0f7a52-6c1e-4f0a-9d5e-2f6a3c1b7e88'

  it('have only the ID of the file and the page', () => {
    expect(originalKey(id)).toBe(`books/${id}/original.pdf`)
    expect(pageKey(id, 12)).toBe(`books/${id}/pages/12.pdf`)
  })

  it.each(['', 'x', '..', `${id}/..`, `../${id}`, `${id}\n`, id.toUpperCase(), 'كتاب'])('are not made from %j', (bad) => {
    expect(() => originalKey(bad)).toThrow()
    expect(() => pageKey(bad, 1)).toThrow()
  })

  it.each([0, -1, 1.5, NaN, Infinity])('are not made for page %d', (page) => {
    expect(() => pageKey(id, page)).toThrow()
  })
})

describe('the size of a file', () => {
  it.each([
    [1, 1],
    [1024 * 1024, 1],
    [1.4 * 1024 * 1024, 1],
    [1.6 * 1024 * 1024, 2],
    [150 * 1024 * 1024, 150],
    [MAX_FILE_BYTES, 500],
  ])('%d bytes are %d megabytes', (bytes, shown) => {
    expect(megabytes(bytes)).toBe(shown)
  })

  it('is shown in whole numbers', () => {
    expect(fillText(messages.books.download, { size: megabytes(1) })).toBe('تحميل (1 ميغابايت)')
    expect(fillText(messages.books.size, { size: megabytes(MAX_FILE_BYTES) })).toBe('500 ميغابايت')
  })
})
