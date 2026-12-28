import { Link } from '@/components/ui/Link'
export type Task = {
  /** Two tasks can lead to one page */
  id: string
  href: string
  title: string
  /** Below the title, for example the classes. Empty ones are left out */
  lines?: string[]
  /** How many wait */
  count?: number
}

/** What waits for the user of a main page. The whole row is the link */
export function TaskList({ tasks }: { tasks: Task[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2 sm:gap-3">
      {tasks.map(({ id, href, title, lines = [], count }) => (
        <li key={id} className="min-w-0">
          <Link
            href={href}
            className="flex h-full min-h-13 items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 hover:border-field-border hover:bg-tint"
          >
            <span className="min-w-0 flex-1 wrap-anywhere">
              <span className="block font-bold text-primary">{title}</span>
              {lines.filter(Boolean).map((line, index) => (
                <span key={index} className="block text-sm text-muted">{line}</span>
              ))}
            </span>
            {/* The space is for screen readers, between the title and the number */}
            {count !== undefined && <> <span className="min-w-9 rounded-full bg-tint px-2 text-center font-bold text-primary-strong tabular-nums">{count}</span></>}
          </Link>
        </li>
      ))}
    </ul>
  )
}
