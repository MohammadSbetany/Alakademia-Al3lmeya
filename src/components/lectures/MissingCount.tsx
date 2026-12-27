import { fillText, messages } from '@/lib/i18n'
import { getMissingCount } from '@/lib/lectures'

/** 8.3: the number on the admin dashboard. The page has checked that the user is an admin */
export async function MissingCount() {
  return fillText(messages.lectures.new.missingCount, { count: await getMissingCount() })
}
