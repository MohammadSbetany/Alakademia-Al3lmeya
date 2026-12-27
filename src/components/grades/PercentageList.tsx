import type { Percentages } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'
import { TotalText } from './TotalText'

const texts = messages.grades

/** The parts of an offering with their percentages, and the line of 2.4 until they total 100 */
export function PercentageList({ of: { parts, total, isFull } }: { of: Percentages }) {
  return (
    <div className="max-w-xl rounded-xl border border-line bg-surface px-4 py-2">
      <dl className="divide-y divide-line">
        {parts.map((part) => (
          <div key={part.key} className="flex items-start justify-between gap-3 py-2">
            <dt className="min-w-0">
              {part.name}
              {part.percentage === '0' && <span className="block text-sm text-muted">{texts.notCounted}</span>}
            </dt>
            <dd className="shrink-0 font-bold">
              <bdi dir="ltr">{part.percentage}%</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <p className={`border-t border-line py-2 font-bold ${isFull ? '' : 'text-danger'}`}>
        <TotalText total={total} isFull={isFull} />
      </p>
    </div>
  )
}
