import { messages } from '@/lib/i18n'
import type { Status } from '@/lib/lectures'

export type ListRow = { id: string; name: string; className: string; status: Status }

export const statusText = (status: Status) => messages.lectures.status[status ?? 'NONE']

/** The list to read, without a way to record: before the start, after the day, and a cancelled lecture */
export function AttendanceList({ rows }: { rows: ListRow[] }) {
  if (rows.length === 0) return <p className="text-muted">{messages.lectures.noStudents}</p>
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-surface list-columns">
      {rows.map((row, index) => (
        // A key is sent to the browser, and nobody needs the IDs of the students here (11.10)
        <li key={index} className="px-3 py-2">
          <p className="font-bold">{row.name}</p>
          <p className="text-sm text-muted">
            {row.className} · {statusText(row.status)}
          </p>
        </li>
      ))}
    </ul>
  )
}
