import { StatusBadge } from '@/components/ui/StatusBadge'
import type { MembershipControls } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { dayText } from './DateRange'

const texts = messages.academics

export function StatusLabel({ status }: { status: MembershipControls['status'] }) {
  return <StatusBadge tone={status === 'CURRENT' || status === 'PASSED' ? 'positive' : 'neutral'}>{texts.status[status]}</StatusBadge>
}

export function MembershipPeriod({ startedOn, endedOn }: Pick<MembershipControls, 'startedOn' | 'endedOn'>) {
  return endedOn
    ? fillText(texts.pages.period, { from: dayText(startedOn), to: dayText(endedOn) })
    : fillText(texts.pages.fromDay, { from: dayText(startedOn) })
}
