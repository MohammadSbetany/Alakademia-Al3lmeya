import { describe, expect, it } from 'vitest'
import { hasOwnOrigin } from '@/lib/security'

const check = (headers: Record<string, string>) => hasOwnOrigin(new Headers(headers))

describe('hasOwnOrigin', () => {
  it('accepts the site itself, with and without a port', () => {
    expect(check({ origin: 'https://site.example', host: 'site.example' })).toBe(true)
    expect(check({ origin: 'http://localhost:3000', host: 'localhost:3000' })).toBe(true)
  })

  it('uses the host that the hosting proxy forwards', () => {
    expect(check({ origin: 'https://site.example', host: '10.0.0.1', 'x-forwarded-host': 'site.example' })).toBe(true)
    expect(check({ origin: 'https://10.0.0.1', host: '10.0.0.1', 'x-forwarded-host': 'site.example' })).toBe(false)
  })

  it.each([
    'https://evil.example', 'https://site.example.evil', 'https://evil.example/site.example', 'https://sub.site.example',
    'https://site.example:81', 'https://site.example@evil.example',
  ])('refuses the other site %s', (origin) => {
    expect(check({ origin, host: 'site.example' })).toBe(false)
  })

  it('refuses a missing or broken origin', () => {
    expect(check({ host: 'site.example' })).toBe(false)
    for (const origin of ['null', '', 'site.example', 'https://']) expect(check({ origin, host: 'site.example' })).toBe(false)
  })

  it('refuses everything without a host', () => {
    expect(check({ origin: 'https://site.example' })).toBe(false)
    expect(check({ origin: 'null' })).toBe(false)
    expect(check({})).toBe(false)
  })
})
