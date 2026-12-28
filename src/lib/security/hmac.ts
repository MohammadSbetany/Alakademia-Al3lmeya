import { createHmac } from 'node:crypto'
import { env } from '@/lib/config/env'

const hmac = (secret: string, text: string): string => createHmac('sha256', secret).update(text).digest('hex')

/** HMAC_SECRET and then every extra secret, the oldest first */
export function siteSecrets(): string[] {
  const { HMAC_SECRET, HMAC_SECRET_EXTRA } = env
  return [HMAC_SECRET, ...HMAC_SECRET_EXTRA]
}

/** Puts one more secret around a value. So `npm run add-secret` needs no ID number (security-operations §7.2) */
export const wrapHmac = (value: string, extraSecret: string): string => hmac(extraSecret, value)

/** The value of a text for these secrets. Only for the ID numbers and the check value: both need the same steps */
export function hmacWithSecrets(text: string, [first, ...extra]: string[] = siteSecrets()): string {
  return extra.reduce(wrapHmac, hmac(first, text))
}

/** Takes an ID number from normalizeIdNumber. The result is a secret too: never log or return it. */
export function computeIdNumberHmac(idNumber: string): string {
  return hmacWithSecrets(idNumber)
}

/** The only form in which an ID number may be shown */
export function maskIdNumber(last4: string): string {
  return `****${last4}`
}

/** Never more than half of the number: a short one shows only 3 */
export function extractLast4Digits(idNumber: string): string {
  return idNumber.slice(-Math.min(4, Math.floor(idNumber.length / 2)))
}
