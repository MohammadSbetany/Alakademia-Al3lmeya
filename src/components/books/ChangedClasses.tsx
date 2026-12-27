// Pure rules without a database, so the browser can use them. '@/lib/academics' needs the database
import { yearName } from '@/lib/academics/rules'
import type { ChangedClass } from '@/lib/books'
import { messages } from '@/lib/i18n'

/** 4.7: the classes whose book changes, for a confirmation dialog. Null: the change cannot move any class */
export function ChangedClasses({ classes }: { classes: ChangedClass[] | null }) {
  if (!classes) return null
  if (classes.length === 0) return <p>{messages.books.admin.noClasses}</p>
  return (
    <div className="flex flex-col gap-1">
      <p className="font-bold">{messages.books.admin.classesChange}</p>
      <ul className="flex flex-col gap-1">
        {classes.map((c) => (
          <li key={c.id} className="wrap-break-word">
            {c.name}
            <span className="block text-sm text-muted">
              {messages.academics.studyYear[c.studyYear as 1 | 2 | 3 | 4]} ·{' '}
              <bdi dir="ltr">{yearName({ startDate: c.yearStart, endDate: c.yearEnd })}</bdi>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
