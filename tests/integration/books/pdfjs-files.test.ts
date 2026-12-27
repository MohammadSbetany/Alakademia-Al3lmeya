import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { root, startBuiltServer } from '../setup/built-server'

// The files of pdfjs on the built site. built-server.test.ts checks the policy of the pages

const { version } = JSON.parse(readFileSync(join(root, 'node_modules/pdfjs-dist/package.json'), 'utf8')) as { version: string }
const FOREVER = 'public, max-age=31536000, immutable'

describe('the files of pdfjs', () => {
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  beforeAll(async () => void (server = await startBuiltServer()), 30_000)
  afterAll(() => server?.stop())

  it.each(['wasm/openjpeg.wasm', 'wasm/jbig2.wasm', 'cmaps/UniGB-UTF16-H.bcmap', 'standard_fonts/LiberationSans-Regular.ttf', 'iccs/CGATS001Compat-v2-micro.icc'])(
    'are kept by the browser: %s',
    async (file) => {
      const response = await fetch(`${server.url}/pdfjs/${version}/${file}`)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe(FOREVER)
      expect(response.headers.get('x-content-type-options')).toBe('nosniff')
      if (file.endsWith('.wasm')) expect(response.headers.get('content-type')).toBe('application/wasm')
      const original = readFileSync(join(root, 'node_modules/pdfjs-dist', file))
      expect(Buffer.from(await response.arrayBuffer()).equals(original)).toBe(true)
    }
  )

  it('are not kept when they do not exist', async () => {
    const response = await fetch(`${server.url}/pdfjs/0.0.0/wasm/openjpeg.wasm`)
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).not.toBe(FOREVER)
  })

  it('and every other refusal in this folder is not kept', async () => {
    const file = `${server.url}/pdfjs/${version}/wasm/openjpeg.wasm`
    const requests: [number, string, RequestInit][] = [
      [404, `${file}x`, {}], [404, `${file}x`, { method: 'HEAD' }], [404, `${file}x`, { headers: { rsc: '1' } }],
      [404, `${server.url}/pdfjs/..%2f..%2fpackage.json`, {}], [404, `${server.url}/pdfjs/a%00b`, {}],
      [405, file, { method: 'POST' }], [416, file, { headers: { range: 'bytes=99999999-' } }],
    ]
    for (const [status, address, init] of requests) {
      const response = await fetch(address, init)
      expect([address, response.status]).toEqual([address, status])
      expect(response.headers.get('cache-control')).toContain('no-store')
    }
  })

  it('do not change the headers of a page', async () => {
    const { headers } = await fetch(`${server.url}/login`)
    expect(headers.get('cache-control')).toContain('no-store')
    expect(headers.get('content-security-policy')).toContain("'strict-dynamic'")
  })

  it('are only of this version, without the engine for scripts, and not in Git', () => {
    const folder = join(root, 'public/pdfjs')
    expect(readdirSync(folder)).toEqual([version])
    expect(readdirSync(join(folder, version, 'wasm')).filter((file) => file.includes('eval'))).toEqual([])
    expect(execFileSync('git', ['status', '--porcelain', '--', 'public'], { cwd: root, encoding: 'utf8' })).toBe('')
  })
})
