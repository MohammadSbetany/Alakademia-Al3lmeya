import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import manifest from '@/app/manifest'
import { Logo } from '@/components/layout/Logo'
import { messages } from '@/lib/i18n'

const root = fileURLToPath(new URL('../../..', import.meta.url))

/** The width and height that a PNG file really has */
function pngSize(path: string): string {
  const file = readFileSync(`${root}/${path}`)
  expect(file.toString('latin1', 1, 4)).toBe('PNG')
  return `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`
}

describe('the logo', () => {
  it('is a file of the site and is skipped by screen readers', () => {
    const html = renderToStaticMarkup(<Logo className="h-9" />)
    expect(html).toContain('alt=""')
    expect(existsSync(`${root}/public${html.match(/src="([^"]+)"/)![1]}`)).toBe(true)
  })

  it('has no script, style or outside address', () => {
    for (const path of ['public/images/logo.svg', 'src/app/icon.svg']) {
      const svg = readFileSync(`${root}/${path}`, 'utf8').replace('xmlns="http://www.w3.org/2000/svg"', '')
      expect(svg).not.toMatch(/<script|<style|<foreignObject|\son\w+=|https?:|data:/i)
    }
  })
})

describe('the icons', () => {
  it('of the manifest exist in the size it names', () => {
    const icons = manifest().icons!
    expect(icons.map((icon) => icon.purpose ?? 'any')).toEqual(['any', 'any', 'maskable'])
    for (const icon of icons) expect(pngSize(`public${icon.src}`)).toBe(icon.sizes)
  })

  it('for an iPhone has 180 pixels', () => {
    expect(pngSize('src/app/apple-icon.png')).toBe('180x180')
  })

  it('stand above the Arabic name', () => {
    expect(manifest()).toMatchObject({ name: messages.app.name, short_name: messages.app.shortName, lang: 'ar', dir: 'rtl' })
  })
})
