import { getRequestCount } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

/** 11.9: the number on the admin dashboard. The page has checked that the user is an admin */
export async function RequestCount({ adminId }: { adminId: string }) {
  const count = await getRequestCount({ id: adminId, role: 'ADMIN' })
  return fillText(messages.examsNew.requestCount, { count })
}
