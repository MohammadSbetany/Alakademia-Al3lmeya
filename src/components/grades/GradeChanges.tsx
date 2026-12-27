import type { GradeChange } from '@/lib/academics/warnings'
import { messages } from '@/lib/i18n'

/** 1.3: the students whose grade changes, with the old and the new one. The dialog around it scrolls */
export function GradeChanges({ changes }: { changes: GradeChange[] }) {
  if (changes.length === 0) return null
  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {changes.map((change, index) => (
        <li key={index} className="px-3 py-2">
          <p className="font-bold leading-snug">{change.name}</p>
          <p className="text-sm">
            {/* Two blocks: a long partial grade starts on its own line */}
            <bdi className="inline-block text-muted">{change.old}</bdi>{' '}
            <span className="inline-block">
              {/* It points to the left, where the next text of the line stands */}
              <span aria-hidden="true">← </span>
              <span className="sr-only">{messages.grades.becomes} </span>
              <bdi className="font-bold">{change.new}</bdi>
            </span>
          </p>
        </li>
      ))}
    </ul>
  )
}
