import type { Slot } from '@/lib/lectures/time'
import { LectureWhen } from './LectureCard'

export type DatedRow = Slot & { status: string; note?: string }

/** The lectures of one student: date, times and status as text */
export function DatedList({ rows }: { rows: DatedRow[] }) {
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
      {rows.map(({ status, note, ...slot }, index) => (
        <li key={index} className="flex items-center justify-between gap-3 px-3 py-2">
          <div>
            <LectureWhen {...slot} />
            {note && <p className="text-sm text-muted">{note}</p>}
          </div>
          <p className="shrink-0 font-bold">{status}</p>
        </li>
      ))}
    </ul>
  )
}
