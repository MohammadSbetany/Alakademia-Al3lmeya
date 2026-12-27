import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getMessage, messages, type MessageKey } from '@/lib/i18n'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const design = readFileSync(join(root, '.kiro/specs/foundation-auth/design.md'), 'utf8')

// Rows of the "Error messages" table: | Scenario | `key` | text |
const rows = [...design.matchAll(/^\| [^|]+ \| `([a-z]+\.[A-Za-z]+)` \| ([^|]+) \|$/gm)].map(
  ([, key, text]) => [key as MessageKey, text.trim()] as const
)

describe('error messages', () => {
  it('finds the whole table in the design', () => {
    expect(rows).toHaveLength(15)
  })

  it.each(rows)('%s matches the design exactly', (key, text) => {
    expect(getMessage(key)).toBe(text)
  })

  it('has no error key that the design does not list', () => {
    const keys = (['account', 'auth'] as const).flatMap((group) =>
      Object.keys(messages[group]).map((name) => `${group}.${name}`)
    )
    expect(keys.sort()).toEqual(rows.map(([key]) => key).sort())
  })
})

describe('the texts of academic-structure', () => {
  const requirements = readFileSync(join(root, '.kiro/specs/academic-structure/requirements.md'), 'utf8')
  const lines = requirements.split('\n')
  const ARABIC = /\p{Script=Arabic}/u
  /** [study year] in the requirements is {studyYear} in the messages */
  const toMessage = (text: string) => text.replace('[study year]', '{studyYear}').replace(/\[(\w+)\]/g, '{$1}')
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  const all = collect(messages)

  it('has every quoted text, exactly', () => {
    const quoted = lines
      .filter((line) => !line.startsWith('|'))
      .flatMap((line) => [...line.matchAll(/"([^"]+)"/g)].map(([, text]) => toMessage(text)))
      .filter((text) => ARABIC.test(text))
    expect(new Set(quoted).size).toBeGreaterThan(60)
    expect(quoted.filter((text) => !all.includes(text))).toEqual([])
  })

  it('has every warning under its code', () => {
    const rows = lines.flatMap((line) => line.match(/^\| (W\d+) \| .+ \| (.+) \|$/)?.slice(1) ?? [])
    const expected: Record<string, string> = {}
    for (let i = 0; i < rows.length; i += 2) expected[rows[i]] = toMessage(rows[i + 1])
    const warnings = Object.entries(messages.warning).filter(([key]) => /^W\d+$/.test(key))
    expect(Object.keys(expected)).toHaveLength(18)
    expect(Object.fromEntries(warnings)).toEqual(expected)
  })

  /** The Arabic cells in the last column of the table after a criterion */
  const table = (criterion: string) => {
    const start = lines.findIndex((line) => line.startsWith(`${criterion} `))
    const first = lines.findIndex((line, i) => i > start && line.startsWith('|'))
    const end = lines.findIndex((line, i) => i > first && !line.startsWith('|'))
    const cells = lines.slice(first, end).map((line) => line.split('|').at(-2)!.trim())
    return cells.filter((text) => ARABIC.test(text)).sort()
  }

  it('has every reason for waiting, and every label of a class', () => {
    expect(table('15.2')).toHaveLength(4)
    expect(Object.values(messages.academics.waiting).sort()).toEqual(table('15.2'))
    const { MISTAKE, ...labels } = messages.academics.status
    expect(table('17.1')).toHaveLength(4)
    expect(Object.values(labels).sort()).toEqual(table('17.1'))
    expect(all).toContain(MISTAKE)
  })
})

describe('Arabic text', () => {
  const arabic = /\p{Script_Extensions=Arabic}/u
  const src = join(root, 'src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((file) => join(src, file))
    // An image is not text: its bytes can look like Arabic letters
    .filter((file) => statSync(file).isFile() && !file.endsWith('.png'))
  const withArabic = files
    .filter((file) => arabic.test(readFileSync(file, 'utf8')))
    .map((file) => relative(root, file))

  it('is only in the messages file', () => {
    expect(files.length).toBeGreaterThan(5)
    expect(withArabic).toEqual(['src/lib/i18n/messages/ar.ts'])
  })
})
