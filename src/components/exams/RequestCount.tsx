import { cache } from 'react'
import { getRequestCount } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

/** cache(): the main page shows each number twice, and counts it once */
export const requestCount = cache((adminId: string) => getRequestCount({ id: adminId, role: 'ADMIN' }))

/** 11.9: the number on the admin dashboard. The page has checked that the user is an admin */
export async function RequestCount({ adminId }: { adminId: string }) {
  const count = await requestCount(adminId)
  return fillText(messages.examsNew.requestCount, { count })
}
