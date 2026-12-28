import type { PlanSubject } from '@/lib/academics'
import { messages } from '@/lib/i18n'

const texts = messages.academics

/** One part of what a transfer does */
export function PlanList({ title, subjects }: { title: string; subjects: PlanSubject[] }) {
  return (
    <div>
      <h2 className="font-bold">{title}</h2>
      {subjects.length === 0 ? (
        <p className="text-sm text-muted">{texts.pages.nothing}</p>
      ) : (
        <ul>
          {subjects.map((subject) => (
            <li key={subject.offeringId}>
              {subject.subject} · {texts.semester[subject.semester]}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
