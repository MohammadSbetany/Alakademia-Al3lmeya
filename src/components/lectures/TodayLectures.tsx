import type { ReactNode } from 'react'
import { DashboardSection } from '@/components/layout/DashboardSection'
import { messages } from '@/lib/i18n'
import type { Today } from '@/lib/lectures'

/** The lectures of today on a main page, or the next one. Without both, nothing */
export function TodayLectures<T>({ today, next, card }: Today<T> & { card: (lecture: T) => ReactNode }) {
  const { today: title, nextLecture } = messages.dashboard
  return (
    <>
      {today.length > 0 && (
        <DashboardSection title={title}>
          <ul className="grid gap-3">
            {today.map((lecture, index) => (
              <li key={index}>{card(lecture)}</li>
            ))}
          </ul>
        </DashboardSection>
      )}
      {next && <DashboardSection title={nextLecture}>{card(next)}</DashboardSection>}
    </>
  )
}
