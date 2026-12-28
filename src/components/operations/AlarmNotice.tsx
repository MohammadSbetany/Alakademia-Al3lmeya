import { Icon } from '@/components/ui/Icon'
import { Link } from '@/components/ui/Link'
import { messages } from '@/lib/i18n'
import { currentAlarms } from '@/lib/operations'

/** 5.5: only while an alarm is active. Nothing when the alarms cannot be read. The page has checked that the user is an admin */
export async function AlarmNotice() {
  const alarms = await currentAlarms()
  if (!alarms?.some(({ since }) => since)) return null
  return (
    <Link
      href="/admin/site-status"
      className="flex min-h-11 items-center gap-3 rounded-xl border border-danger bg-surface px-4 py-3 font-bold text-danger underline underline-offset-4 hover:text-danger-strong"
    >
      <Icon name="status" />
      {messages.siteStatus.notice}
    </Link>
  )
}
