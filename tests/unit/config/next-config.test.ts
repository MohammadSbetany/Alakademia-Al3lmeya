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
