import type { ReactNode } from 'react'
import { Link } from '@/components/ui/Link'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { formatDay, formatSlot, formatWeekday, messages } from '@/lib/i18n'
import type { Slot } from '@/lib/lectures'

/** Weekday, date and times. The same everywhere */
export function LectureWhen({ day, start, end }: Slot) {
  return (
    // Two parts, so a narrow screen breaks the line between the day and the times
    <p className="flex flex-wrap gap-x-3">
      <span>
        {formatWeekday(day)}
        {messages.ui.listSeparator}
        {formatDay(day)}
      </span>
      <span>{formatSlot({ start, end })}</span>
    </p>
  )
}

type Props = {
  title: string
  /** h2 directly under the title of the page, h3 in a part of the page with its own title */
  level?: 'h2' | 'h3'
  /** The page of the lecture */
  href?: string
  slot: Slot
  badge?: { text: string; positive?: boolean }
  /** Classes, teachers: one line each. Empty ones are left out */
  lines?: string[]
  /** For example a checkbox */
  leading?: ReactNode
  /** Notes and buttons */
  children?: ReactNode
}

/** One lecture in a list, for every role. It shows only what the page gives it */
export function LectureCard({ title, level: Title = 'h3', href, slot, badge, lines = [], leading, children }: Props) {
  return (
    <article className="flex h-full gap-3 rounded-xl border border-line bg-surface p-4">
      {leading}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <Title className="min-w-0 font-bold">
            {href ? (
              // Many lectures have the same subject, so the name of the link has the day and the times
              <Link
                href={href}
                aria-label={[title, formatWeekday(slot.day), formatDay(slot.day), formatSlot(slot)].join(messages.ui.listSeparator)}
                className="inline-flex min-h-11 min-w-11 items-center text-primary underline underline-offset-4"
              >
                {title}
              </Link>
            ) : (
              title
            )}
          </Title>
          {badge && <StatusBadge tone={badge.positive ? 'positive' : 'neutral'}>{badge.text}</StatusBadge>}
        </div>
        <LectureWhen {...slot} />
        {lines.filter(Boolean).map((line, index) => (
          <p key={index} className="text-sm text-muted">
            {line}
          </p>
        ))}
        {children}
      </div>
    </article>
  )
}
