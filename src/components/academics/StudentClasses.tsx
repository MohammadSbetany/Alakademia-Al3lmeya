import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import type { StudentClass } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { ClassPeriod } from './ClassName'
import { StatusLabel } from './MembershipStatus'

const texts = messages.academics

/** Every class of the student with its one label, as text (17.1, 17.5) */
export function StudentClasses({ classes }: { classes: StudentClass[] }) {
  if (classes.length === 0) {
    return <EmptyNote text={texts.note.noClasses} hint={messages.emptyHint.enrolled} />
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {classes.map((row) => (
        <li key={row.id}>
          <Link
            href={`/student/classes/${row.id}`}
            className="flex h-full flex-col gap-2 rounded-xl border border-line bg-surface p-4 hover:bg-tint"
          >
            <span className="flex items-start justify-between gap-2">
              <span className="flex min-w-0 flex-col">
                <span className="font-bold">{row.name}</span>
                <span className="text-sm text-muted">
                  <ClassPeriod studyYear={row.studyYear} year={{ id: '', name: row.year }} />
                </span>
              </span>
              <StatusLabel status={row.label} />
            </span>
            {row.subjects.length > 0 && <span className="text-sm">{row.subjects.join(messages.ui.listSeparator)}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )
}
