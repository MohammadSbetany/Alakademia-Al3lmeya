import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

// What the files of src/ import. Names are relative to src/, for example 'lib/db/index.ts'

const src = join(import.meta.dirname, '../../src')

export const sourceFiles = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.startsWith('generated/'))

export const readSource = (file: string) => readFileSync(join(src, file), 'utf8')

/** `npm run check:data` of the operator looks at every table. The test of the audit log checks that nothing of the site imports them */
export const DATA_CHECK = ['lib/db/queries/data-rules.ts', 'lib/db/queries/database-rules.ts']

const TYPES_ONLY = /\b(?:import|export)\s+type\s+(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+)\s+from\s+(['"])[^'"\n]+\1/g
const ENDINGS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']

function resolve(from: string, name: string): string | undefined {
  const path = name.startsWith('@/') ? join(src, name.slice(2)) : join(dirname(join(src, from)), name)
  const found = ENDINGS.map((ending) => path + ending).find((file) => existsSync(file) && statSync(file).isFile())
  return found && relative(src, found)
}

/** Every text in quotes that is the name of a file, so no way to write an import is forgotten */
export function importsIn(source: string, from: string): string[] {
  const names = [...source.matchAll(/(['"`])((?:@\/|\.\.?\/)[^'"`\n]*)\1/g)].map((match) => match[2])
  return [...new Set(names.map((name) => resolve(from, name)).filter((file) => file !== undefined))]
}

/** `values`: without `import type`, which is gone at runtime */
export function importsOf(file: string, { values = false } = {}): string[] {
  const source = readSource(file)
  return importsIn(values ? source.replace(TYPES_ONLY, '') : source, file)
}

/** The file and everything that it imports, also through other files */
export function reachedFrom(file: string, options?: { values?: boolean }): string[] {
  const seen = new Set([file])
  for (const next of seen) {
    if (!next.startsWith('generated/')) for (const found of importsOf(next, options)) seen.add(found)
  }
  return [...seen]
}
