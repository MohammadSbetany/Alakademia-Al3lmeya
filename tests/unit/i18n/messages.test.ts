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
    expect(rows).toHaveLength(19)
  })

  it.each(rows)('%s matches the design exactly', (key, text) => {
    expect(getMessage(key)).toBe(text)
  })

  it('has no error key that the design does not list', () => {
    const keys = (['account', 'auth', 'activation'] as const).flatMap((group) =>
      Object.keys(messages[group]).map((name) => `${group}.${name}`)
    )
    expect(keys.sort()).toEqual(rows.map(([key]) => key).sort())
  })
})

describe('Arabic text', () => {
  const arabic = /\p{Script_Extensions=Arabic}/u
  const src = join(root, 'src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((file) => join(src, file))
    .filter((file) => statSync(file).isFile())
  const withArabic = files
    .filter((file) => arabic.test(readFileSync(file, 'utf8')))
    .map((file) => relative(root, file))

  it('is only in the messages file', () => {
    expect(files.length).toBeGreaterThan(5)
    expect(withArabic).toEqual(['src/lib/i18n/messages/ar.ts'])
  })
})
