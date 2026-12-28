import { afterEach, describe, expect, it, vi } from 'vitest'

async function devOrigins(nodeEnv: string, phoneHost: string | undefined) {
  vi.resetModules()
  vi.stubEnv('NODE_ENV', nodeEnv)
  vi.stubEnv('PHONE_HOST', phoneHost)
  return (await import('../../../next.config')).default.allowedDevOrigins
}

afterEach(() => vi.unstubAllEnvs())

describe('PHONE_HOST', () => {
  it.each(['192.168.1.20', 'my-mac.local', 'laptop'])('lets %s use the development server', async (host) => {
    expect(await devOrigins('development', host)).toEqual([host])
  })

  it.each([undefined, ''])('adds nothing when it is %j', async (host) => {
    expect(await devOrigins('development', host)).toBeUndefined()
  })

  it.each(['production', 'test'])('adds nothing in %s', async (nodeEnv) => {
    expect(await devOrigins(nodeEnv, '192.168.1.20')).toBeUndefined()
  })

  it.each([
    '*',
    '**.example.com',
    '*.local',
    'http://192.168.1.20',
    '192.168.1.20:3000',
    '192.168.1.20/path',
    '192.168.1.20 evil.example',
    'a.example,b.example',
    '999.1.1.1',
    '1.2.3',
  ])('refuses %j', async (host) => {
    expect(await devOrigins('development', host)).toBeUndefined()
  })
})

describe('the button of the development server', () => {
  it.each([['192.168.1.20', false], [undefined, undefined]])('with PHONE_HOST %j is %j', async (host, expected) => {
    vi.resetModules()
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('PHONE_HOST', host)
    expect((await import('../../../next.config')).default.devIndicators).toBe(expected)
  })
})

describe('Strict-Transport-Security (17.11)', () => {
  it.each([['production', 'max-age=31536000'], ['development', undefined], ['test', undefined]])('in %s is %j', async (nodeEnv, expected) => {
    vi.resetModules()
    vi.stubEnv('NODE_ENV', nodeEnv)
    const [all] = await (await import('../../../next.config')).default.headers!()
    expect(all.source).toBe('/:path*')
    expect(all.headers.find(({ key }) => key === 'Strict-Transport-Security')?.value).toBe(expected)
  })
})

describe('Cache-Control of the files of the site', () => {
  it('lets a phone keep fonts and pictures, and names no page', async () => {
    const rules = await (await import('../../../next.config')).default.headers!()
    const kept = rules.filter(({ headers }) => headers.some(({ key }) => key === 'Cache-Control')).map(({ source }) => source)
    expect(kept).toEqual(['/fonts/:path*', '/images/:path*', '/pdfjs/:path*'])
  })
})
