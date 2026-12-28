import { existsSync, globSync, readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { root } from './setup/built-server'

// What a phone must load on its first visit, from the files of the production build (security-operations, design §17).
// `npm run measure:pages` measures the same in a browser, with the times

const next = `${root}/.next`
if (!existsSync(`${next}/BUILD_ID`)) throw new Error('Run `npm run build` first')

/** The files of Next.js and React, which every page loads */
const shared: string[] = JSON.parse(readFileSync(`${next}/build-manifest.json`, 'utf8')).rootMainFiles

/** The JavaScript files that the HTML of this route names: the shared ones and those of its Client Components */
function firstFiles(manifest: string): string[] {
  const context = { globalThis: { __RSC_MANIFEST: {} as Record<string, { entryJSFiles: Record<string, string[]> }> } }
  runInNewContext(readFileSync(manifest, 'utf8'), context)
  const [route] = Object.values(context.globalThis.__RSC_MANIFEST)
  return [...new Set([...shared, ...Object.values(route.entryJSFiles).flat()])]
}
const manifestOf = (route: string) => `${next}/server/app${route}/page_client-reference-manifest.js`
const sent = (files: string[]) => files.reduce((sum, file) => sum + gzipSync(readFileSync(`${next}/${file}`)).length, 0)

/** kB of JavaScript as sent, on 2026-12-28: 186, 191 and 196. The limit leaves room for about 10% more */
const LIMIT = 215_000

describe('the weight of the first visit', () => {
  it.each(['/login', '/student/dashboard', '/exams/[id]/attempt'])('the JavaScript of %s stays under the limit', (route) => {
    const files = firstFiles(manifestOf(route))
    expect(files.length).toBeGreaterThan(shared.length)
    expect(sent(files)).toBeGreaterThan(100_000) // Else this test reads the wrong files
    expect(sent(files)).toBeLessThan(LIMIT)
  })

  it('no page loads a large library before it is needed', () => {
    const manifests = globSync('**/page_client-reference-manifest.js', { cwd: `${next}/server/app` })
    expect(manifests.length).toBeGreaterThan(80)
    // The largest is React with 235 kB. The PDF reader has 500 kB and comes only when a book or a file of answers opens
    const large = manifests.flatMap((manifest) =>
      firstFiles(`${next}/server/app/${manifest}`).filter((file) => readFileSync(`${next}/${file}`).length > 300_000).map((file) => `${manifest}: ${file}`))
    expect(large).toEqual([])
  })

  it('the styles of all pages are one small file', () => {
    const styles = globSync('static/chunks/*.css', { cwd: next })
    expect(styles).toHaveLength(1)
    expect(sent(styles)).toBeLessThan(12_000) // 8.5 kB on 2026-12-28
  })
})
