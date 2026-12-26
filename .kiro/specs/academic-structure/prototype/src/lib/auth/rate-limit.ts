import type { Prisma } from '@/generated/prisma/client'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import {
  countFailures,
  countFailuresAndPending,
  createAttempt,
  finishAttempt,
  hasActiveLock,
  saveLock,
  waitForKeys,
} from '@/lib/db/queries/rate-limits'

const WINDOW_MS = 15 * 60 * 1000

export type AttemptInput = {
  phoneNumber: string
  idNumberHmac: string
  ipAddress: string | null // null: no trusted IP, so the IP limit is skipped
  attemptType: 'login' | 'activation'
}
export type Attempt = AttemptInput & { id: string }

const phoneIdKey = (phoneNumber: string, idNumberHmac: string) =>
  `phone-id:${phoneNumber}:${idNumberHmac}`

// Always in this order: phone + ID, phone, IP. Keys taken in another order could deadlock.
function limitsFor({ phoneNumber, idNumberHmac, ipAddress }: AttemptInput) {
  const limits: { tier: string; key: string; max: number; where: Prisma.LoginAttemptWhereInput }[] = [
    {
      tier: 'phone_id',
      key: phoneIdKey(phoneNumber, idNumberHmac),
      max: 5,
      where: { phoneNumber, idNumberHmac },
    },
    { tier: 'phone', key: `phone:${phoneNumber}`, max: 20, where: { phoneNumber } },
  ]
  if (ipAddress !== null) {
    limits.push({ tier: 'ip', key: `ip:${ipAddress}`, max: 50, where: { ipAddress } })
  }
  return limits
}
