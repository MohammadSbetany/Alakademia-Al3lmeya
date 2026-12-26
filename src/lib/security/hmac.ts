import { createHmac } from 'node:crypto'
import { env } from '@/lib/config/env'

/** Takes an ID number from normalizeIdNumber. The result is a secret too: never log or return it. */
export function computeIdNumberHmac(idNumber: string): string {
  return createHmac('sha256', env.HMAC_SECRET).update(idNumber).digest('hex')
}

/** The only form in which an ID number may be shown */
export function maskIdNumber(last4: string): string {
  return `****${last4}`
}

export function extractLast4Digits(idNumber: string): string {
  return idNumber.slice(-4)
}
