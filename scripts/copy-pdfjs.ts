import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// Copies the files that the reader of the books loads only for some pages: decoders for scans, letters and colours.
// Runs before `next dev` and `next build`. The version is in the path, so browsers may keep the files for a year.

const root = join(import.meta.dirname, '..')
const source = join(root, 'node_modules/pdfjs-dist')
const target = join(root, 'public/pdfjs')
const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')) as { version: string }

for (const folder of ['wasm', 'cmaps', 'standard_fonts', 'iccs']) {
  // Without the engine for the scripts inside a PDF: the site never runs them
  cpSync(join(source, folder), join(target, version, folder), { recursive: true, filter: (file) => !file.includes('quickjs-eval') })
}
for (const old of readdirSync(target)) if (old !== version) rmSync(join(target, old), { recursive: true })
