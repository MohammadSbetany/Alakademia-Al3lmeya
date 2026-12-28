import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import RootLayout, { metadata, viewport } from '@/app/layout'
import { messages } from '@/lib/i18n'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const html = renderToStaticMarkup(
  <RootLayout>
    <p />
  </RootLayout>
)
const preloads = [...html.matchAll(/<link rel="preload"[^>]*>/g)].map(([tag]) => tag)
const source = readFileSync(`${root}/src/app/globals.css`, 'utf8')

function builtCss(): string {
  const dir = `${root}/.next/static`
  expect(existsSync(dir), 'run `npm run build` first').toBe(true)
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => readFileSync(`${dir}/${file}`, 'utf8'))
    .join('\n')
}

describe('the root layout', () => {
  it('is Arabic and right to left', () => {
    expect(html).toMatch(/<html lang="ar" dir="rtl"[ >]/)
  })

  it('takes the page title from the messages file', () => {
    expect(metadata.title).toBe(messages.app.name)
  })

  it('lets users zoom', () => {
    expect(viewport).toEqual({ width: 'device-width', initialScale: 1 })
  })

  it('preloads the regular and bold fonts', () => {
    expect(preloads).toHaveLength(2)
    for (const tag of preloads) {
      expect(tag).toContain('as="font"')
      expect(tag).toContain('type="font/woff2"')
      expect(tag).toContain('crossorigin="anonymous"')
    }
  })

  it('preloads the font files the CSS uses, except the one for Quran signs, and all are woff2 files', () => {
    const used = [...source.matchAll(/url\('([^']+)'\)/g)].map((match) => match[1])
    // Only a page with such a question loads it (QuestionText)
    const quran = '/fonts/ScheherazadeNew-Regular.woff2'
    expect([...preloads.map((tag) => tag.match(/href="([^"]+)"/)![1]), quran]).toEqual(used)
    for (const url of used) {
      expect(readFileSync(`${root}/public${url}`).toString('latin1', 0, 4)).toBe('wOF2')
    }
  })

  it('ships the font license with the fonts', () => {
    expect(readFileSync(`${root}/public/fonts/OFL.txt`, 'utf8')).toContain('SIL OPEN FONT LICENSE')
  })
})

describe('the built CSS', () => {
  it('serves the fonts from the project, with no outside address', () => {
    const css = builtCss()
    expect(css).toContain('/fonts/IBMPlexSansArabic-Regular.woff2')
    expect(css).not.toMatch(/url\(\s*["']?(https?:)?\/\//)
    expect(css).not.toMatch(/@import/)
  })

  it('uses a line height of 1.8', () => {
    expect(builtCss()).toMatch(/--leading-arabic:\s*1\.8/)
  })

  it('uses logical properties, not left or right ones', () => {
    const css = builtCss()
    expect(css).toMatch(/(margin|padding)-inline/)
    expect(css).not.toMatch(/(?<![\w-])(margin|padding|border)-(left|right)(?![\w])[\w-]*\s*:/)
    expect(css).not.toMatch(/(?<![\w-])(left|right)\s*:|text-align:\s*(left|right)/)
  })
})
