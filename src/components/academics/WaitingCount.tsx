import { cache } from 'react'
import { getWaitingCount } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'

/** cache(): the main page shows each number twice, and counts it once */
export const waitingCount = cache(getWaitingCount)

/** 18.1: the number on the admin dashboard. The page has checked that the user is an admin */
export async function WaitingCount() {
  return fillText(messages.academics.new.waitingCount, { count: await waitingCount() })
}
