import { StatusBadge } from '@/components/ui/StatusBadge'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { currentAlarms } from '@/lib/operations'

const texts = messages.siteStatus

/** 5.4: one card for each alarm, active or not. The page has checked that the user is an admin */
export async function SiteStatus() {
  // Not the kept answer, so that a correction is seen at once
  const alarms = await currentAlarms({ fresh: true })
  if (!alarms) return <p className="font-bold text-danger">{texts.unreadable}</p>

  return (
    <ul className="flex flex-col gap-3">
      {alarms.map(({ name, since }) => (
        <li key={name} className={`flex flex-col gap-2 rounded-xl border bg-surface p-4 ${since ? 'border-danger' : 'border-line'}`}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="font-bold">{texts.alarm[name]}</h2>
            {since ? (
              <p className="font-bold text-danger">{fillText(texts.since, { time: formatDateTime(since) })}</p>
            ) : (
              <StatusBadge tone="positive">{texts.good}</StatusBadge>
            )}
          </div>
          {since && <p>{texts.whatToDo[name]}</p>}
        </li>
      ))}
    </ul>
  )
}
