import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getIpNetwork, getTrustedIpAddress, lastMissingAddress } from '@/lib/security'

let logged: ReturnType<typeof vi.spyOn>
let time = Date.parse('2026-12-27T08:00:00Z')

function configure(mode: string, header?: string) {
  vi.stubEnv('NODE_ENV', mode)
  vi.stubEnv('TRUSTED_IP_HEADER', header)
}

const read = (headers: Record<string, string>) => getTrustedIpAddress(new Headers(headers))

beforeEach(() => {
  // Two minutes after the last test, because the error is logged once in a minute
  vi.useFakeTimers({ now: (time += 120_000) })
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/alakademia_test')
  vi.stubEnv('HMAC_SECRET', 'x'.repeat(32))
  // Production needs them
  vi.stubEnv('STORAGE_DRIVER', 'local')
  vi.stubEnv('STORAGE_LOCAL_DIR', '/var/books')
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('getTrustedIpAddress', () => {
  it.each(['production', 'development'])('reads only the configured header in %s', (mode) => {
    configure(mode, 'x-real-ip')
    const others = { 'x-forwarded-for': '9.9.9.9', 'cf-connecting-ip': '8.8.8.8', forwarded: 'for=7.7.7.7' }
    expect(read({ 'X-Real-IP': '203.0.113.5', ...others })).toBe('203.0.113.5')
    expect(read(others)).toBe(mode === 'production' ? null : '127.0.0.1')
  })

  it.each([undefined, 'x-real-ip'])('returns 127.0.0.1 in development without a header (%s)', (header) => {
    configure('development', header)
    expect(read({ 'x-forwarded-for': '9.9.9.9' })).toBe('127.0.0.1')
    expect(logged).not.toHaveBeenCalled()
  })

  it.each([
    ['the setting is missing', undefined, 'TRUSTED_IP_HEADER is not set'],
    ['the setting is empty', '', 'TRUSTED_IP_HEADER is not set'],
    ['the header is missing', 'x-real-ip', 'the trusted IP header is missing'],
  ])('returns null and logs a configuration error in production when %s', (_case, header, problem) => {
    configure('production', header)
    expect(read({ 'x-forwarded-for': '9.9.9.9' })).toBeNull()
    expect(logged.mock.calls).toEqual([[`Configuration error: ${problem}, IP rate limit skipped`]])
  })

  it.each([
    ['nothing', ''],
    ['a list', '1.2.3.4, 5.6.7.8'],
    ['text', 'unknown'],
    ['a port', '1.2.3.4:5678'],
    ['brackets', '[2001:db8::1]'],
    ['a zone name', 'fe80::1%any-text'],
    ['a network', '1.2.3.0/24'],
    ['zeros at the start', '01.2.3.4'],
    ['a short IPv4 address', '1.2.3'],
    ['a number', '16909060'],
    ['a number above 255', '1.2.3.256'],
  ])('refuses %s in production, without logging the value', (_case, value) => {
    configure('production', 'x-real-ip')
    expect(read({ 'x-real-ip': value })).toBeNull()
    expect(logged.mock.calls).toEqual([
      ['Configuration error: the trusted IP header is not one valid IP address, IP rate limit skipped'],
    ])
  })

  it('logs one line a minute for any number of requests, and remembers the last one', () => {
    configure('production', 'x-real-ip')
    const start = Date.now()
    for (let i = 0; i < 1000; i++) expect(read(i % 2 ? {} : { 'x-real-ip': `visitor ${i}` })).toBeNull()
    expect(logged).toHaveBeenCalledTimes(1)
    vi.setSystemTime(start + 59_999)
    read({})
    expect(logged).toHaveBeenCalledTimes(1)
    expect(lastMissingAddress()).toBe(start + 59_999)
    vi.setSystemTime(start + 60_000)
    read({})
    expect(logged).toHaveBeenCalledTimes(2)
    read({ 'x-real-ip': '203.0.113.5' })
    expect(lastMissingAddress()).toBe(start + 60_000)
    // The clock of the server was set back
    vi.setSystemTime(start - 3_600_000)
    read({})
    expect(logged).toHaveBeenCalledTimes(3)
  })

  it('refuses a header that arrives twice', () => {
    configure('production', 'x-real-ip')
    const headers = new Headers([
      ['x-real-ip', '9.9.9.9'],
      ['x-real-ip', '203.0.113.5'],
    ])
    expect(getTrustedIpAddress(headers)).toBeNull()
  })

  it.each([
    ['203.0.113.5', ['203.0.113.5', ' 203.0.113.5 ', '::ffff:203.0.113.5', '::FFFF:cb00:7105', '0:0:0:0:0:ffff:203.0.113.5']],
    ['2001:db8::1', ['2001:db8::1', '2001:DB8::1', '2001:0db8:0000:0000:0000:0000:0000:0001', '2001:db8:0:0::1']],
    ['::1', ['::1', '0:0:0:0:0:0:0:1', '0000::0001']],
  ])('gives %s for every way to write it', (expected, forms) => {
    configure('production', 'x-real-ip')
    for (const form of forms) expect(read({ 'x-real-ip': form })).toBe(expected)
    expect(logged).not.toHaveBeenCalled()
  })
})

describe('getIpNetwork', () => {
  it.each(['203.0.113.5', '127.0.0.1'])('keeps the IPv4 address %s', (ip) => {
    expect(getIpNetwork(ip)).toBe(ip)
  })

  it.each([
    ['2001:db8:1:2:a:b:c:d', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:db8:1:3::1', '2001:db8:1:3::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['2001:db8::2:a:b:c:d', '2001:db8:0:2::/64'],
    ['2001:0:0:2::1', '2001:0:0:2::/64'],
    ['::1', '0:0:0:0::/64'],
    ['64:ff9b::1.2.3.4', '64:ff9b:0:0::/64'],
    ['1:2:3:4:5:6:1.2.3.4', '1:2:3:4::/64'],
  ])('changes %s to %s', (ip, network) => {
    expect(getIpNetwork(ip)).toBe(network)
  })

  it('gives one network for every way to write an address', () => {
    configure('production', 'x-real-ip')
    const forms = ['2001:db8:0:5::1', '2001:DB8:0:5:0:0:0:1', '2001:0db8:0000:0005:ffff:ffff:ffff:ffff', '2001:db8:0:5:0::9']
    const networks = forms.map((form) => getIpNetwork(read({ 'x-real-ip': form })!))
    expect(new Set(networks)).toEqual(new Set(['2001:db8:0:5::/64']))
    // An IPv4 address written as IPv6 is counted as the IPv4 address
    expect(getIpNetwork(read({ 'x-real-ip': '::ffff:203.0.113.5' })!)).toBe('203.0.113.5')
  })
})
