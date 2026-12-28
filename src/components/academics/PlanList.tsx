import type { PlanSubject } from '@/lib/academics'
import { messages } from '@/lib/i18n'

const texts = messages.academics

/** One part of what a transfer does. `note`: what it means for these subjects */
export function PlanList({ title, subjects, note }: { title: string; subjects: PlanSubject[]; note?: string }) {
  return (
    <div>
      <h2 className="font-bold">{title}</h2>
      {subjects.length === 0 ? (
        <p className="text-sm text-muted">{texts.pages.nothing}</p>
      ) : (
        <>
          <ul>
            {subjects.map((subject) => (
              <li key={subject.offeringId}>
                {subject.subject} · {texts.semester[subject.semester]}
              </li>
            ))}
          </ul>
          {note && <p className="text-sm text-muted">{note}</p>}
        </>
      )}
    </div>
  )
}
