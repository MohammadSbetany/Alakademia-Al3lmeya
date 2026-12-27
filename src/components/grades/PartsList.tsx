import { fillText, messages } from '@/lib/i18n'

const texts = messages.grades

/** One part of a subject grade, already as texts */
export type PartRow = { name: string; percentage: string; grade: string | null; notCounted: boolean; notSubmitted: boolean }

/** 12.2, 12.4: each part with its grade and percentage. A part with 0% shows its result out of 100 */
export function PartsList({ parts }: { parts: PartRow[] }) {
  return (
    <ul className="divide-y divide-line">
      {parts.map((part, index) => (
        <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
          <span className="min-w-0 break-words">
            {part.name}{' '}
            <span className="text-sm text-muted">
              ({texts.percentage} <bdi dir="ltr">{part.percentage}%</bdi>)
            </span>
          </span>
          {part.grade === null ? (
            <span className="text-sm text-muted">{texts.partNone}</span>
          ) : (
            <bdi className="font-bold whitespace-nowrap">
              {fillText(texts.outOf, { grade: part.grade, max: part.notCounted ? '100' : part.percentage })}
            </bdi>
          )}
          {part.notSubmitted && <span className="w-full text-sm text-muted">{texts.notSubmitted}</span>}
          {part.notCounted && <span className="w-full text-sm text-muted">{texts.notCounted}</span>}
        </li>
      ))}
    </ul>
  )
}
