import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Link } from '@/components/ui/Link'

type Section = {
  href: string
  label: string
  icon: IconName
  /** For example how many wait. Below the label */
  note?: ReactNode
}

/** The sections of a dashboard, each with its icon. The whole card is the link */
export function DashboardLinks({ sections }: { sections: Section[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {sections.map(({ href, label, icon, note }) => (
        <li key={href}>
          <Link
            href={href}
            className="flex h-full flex-col items-center gap-2 rounded-xl border border-line bg-surface px-3 py-5 text-center hover:border-field-border hover:bg-tint"
          >
            <span className="rounded-full bg-tint p-3 text-primary">
              <Icon name={icon} className="size-7" />
            </span>
            <span className="font-bold">{label}</span>
            {note && <span className="text-sm text-muted">{note}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )
}
