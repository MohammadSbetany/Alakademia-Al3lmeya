import { getWaitingCount } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'

/** 18.1: the number on the admin dashboard. The page has checked that the user is an admin */
export async function WaitingCount() {
  return fillText(messages.academics.new.waitingCount, { count: await getWaitingCount() })
}
