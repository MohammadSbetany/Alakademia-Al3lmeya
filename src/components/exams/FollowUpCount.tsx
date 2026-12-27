import { getFollowUpCount } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

/** 13.2: the number on the admin dashboard. The page has checked that the user is an admin */
export async function FollowUpCount({ adminId }: { adminId: string }) {
  const count = await getFollowUpCount({ id: adminId, role: 'ADMIN' })
  return fillText(messages.examsNew.examCount, { count })
}
