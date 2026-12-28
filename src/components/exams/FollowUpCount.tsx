import { cache } from 'react'
import { getFollowUpCount } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

/** cache(): the main page shows each number twice, and counts it once */
export const followUpCount = cache((adminId: string) => getFollowUpCount({ id: adminId, role: 'ADMIN' }))

/** 13.2: the number on the admin dashboard. The page has checked that the user is an admin */
export async function FollowUpCount({ adminId }: { adminId: string }) {
  const count = await followUpCount(adminId)
  return fillText(messages.examsNew.examCount, { count })
}
