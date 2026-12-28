import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(import.meta.dirname, '../../../src/app/globals.css'), 'utf8')
const colors = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex])
)

// WCAG 2.1 contrast ratio
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(colors[a]), luminance(colors[b])].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

describe('theme colors (WCAG AA)', () => {
  it.each([
    ['ink', 'page'],
    ['ink', 'surface'],
    ['ink', 'tint'],
    ['muted', 'page'],
    ['muted', 'surface'],
    ['on-primary', 'primary'],
    ['on-primary', 'primary-strong'],
    ['on-primary', 'danger'],
    ['on-primary', 'danger-strong'],
    ['primary', 'surface'],
    ['primary', 'page'],
    ['danger', 'surface'],
    ['danger', 'page'],
    ['on-disabled', 'disabled'],
    // Notes, chosen rows and the card of an inactive account
    ['muted', 'tint'],
    ['primary', 'tint'],
    ['primary-strong', 'tint'],
    ['danger', 'tint'],
    ['ink', 'disabled'],
    ['muted', 'disabled'],
    ['primary', 'disabled'],
  ])('text %s on %s is at least 4.5:1', (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    ['field-border', 'surface'],
    ['field-border', 'page'],
    ['danger', 'surface'],
    ['focus', 'surface'],
    ['focus', 'page'],
    ['focus', 'tint'],
    ['focus', 'disabled'],
    ['field-border', 'tint'],
    // What is chosen has this border instead of the one of a field
    ['primary', 'surface'],
  ])('border or outline %s against %s is at least 3:1', (line, background) => {
    expect(contrast(line, background)).toBeGreaterThanOrEqual(3)
  })
})
