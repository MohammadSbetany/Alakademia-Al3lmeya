import { isIP, SocketAddress } from 'node:net'
import { env } from '@/lib/config/env'

const MINUTE = 60_000
// One for the proxy, the pages and the routes, however they are built. If they do not share it, each logs its own line
const shared = globalThis as typeof globalThis & { missingAddress?: { at: number; loggedAt: number } }

/** When a request last came without a trusted address, for the alarm "configuration" (security-operations 5.3). Null: never */
export const lastMissingAddress = (): number | null => shared.missingAddress?.at ?? null

/** Every request can meet this problem, so it is logged at most once in a minute */
function noteMissingAddress(problem: string): void {
  const at = Date.now()
  const loggedAt = shared.missingAddress?.loggedAt
  // A clock that was set back must not silence the log
  const isNew = loggedAt === undefined || Math.abs(at - loggedAt) >= MINUTE
  shared.missingAddress = { at, loggedAt: isNew ? at : loggedAt }
  if (isNew) console.error(`Configuration error: ${problem}, IP rate limit skipped`)
}

/**
 * Reads the client IP only from the header that the hosting proxy sets.
 * Returns null in production when there is no usable address: only the IP limit is skipped then.
 */
export function getTrustedIpAddress(headers: Headers): string | null {
  const name = env.TRUSTED_IP_HEADER
  const value = name ? headers.get(name) : null
  const ip = value === null ? null : canonicalIp(value)
  if (ip !== null) return ip
  if (env.NODE_ENV !== 'production') return '127.0.0.1'

  // Never use a shared fallback address: 200 failures would lock out everyone.
  // The value is not logged, because a visitor may have written it.
  let problem = 'TRUSTED_IP_HEADER is not set'
  if (name) problem = 'the trusted IP header is missing'
  if (value !== null) problem = 'the trusted IP header is not one valid IP address'
  noteMissingAddress(problem)
  return null
}

/**
 * What the IP limit counts by, for an address from getTrustedIpAddress. IPv4 stays the same.
 * IPv6 becomes its /64 network: one visitor owns all of it, and could use a new address each time.
 */
export function getIpNetwork(ip: string): string {
  if (isIP(ip) !== 6) return ip

  // `::` stands for all the missing groups, for example 2001:db8::1
  const [start, end] = ip.split('::').map((part) => part.split(':').filter(Boolean))
  // An IPv4 address at the end takes the place of two groups
  const known = [...start, ...(end ?? [])].reduce((sum, group) => sum + (group.includes('.') ? 2 : 1), 0)
  const groups = [...start, ...Array(8 - known).fill('0'), ...(end ?? [])]
  return `${groups.slice(0, 4).join(':')}::/64`
}

// One address must always give the same text, because the IP limit counts by this text
function canonicalIp(value: string): string | null {
  // A zone name such as fe80::1%abc can be any text
  if (value.includes('%')) return null

  const version = isIP(value)
  if (version === 0) return null
  if (version === 4) return value

  const { address } = new SocketAddress({ address: value, family: 'ipv6' })
  // ::ffff:1.2.3.4 is the IPv4 address 1.2.3.4
  return address.replace(/^::ffff:(?=\d+\.)/, '')
}
