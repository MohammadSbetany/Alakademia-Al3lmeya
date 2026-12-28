import type { ReactNode } from 'react'
import { messages } from '@/lib/i18n'
import type { AdminListItem } from '@/lib/lectures'
import { LectureCard } from './LectureCard'

const texts = messages.lectures

type Props = { lecture: AdminListItem; level?: 'h2' | 'h3'; leading?: ReactNode; children?: ReactNode }

/** A lecture in the lists of admin, with classes, teachers and state (8.2) */
export function AdminLectureCard({ lecture, level, leading, children }: Props) {
  const { id, subject, classes, teachers, state, outside } = lecture
  return (
    <LectureCard
      title={subject}
      level={level}
      href={`/admin/lectures/${id}`}
      slot={lecture}
      badge={{ text: texts.state[state], positive: state === 'RECORDED' }}
      lines={[classes.join(messages.ui.listSeparator), teachers.join(messages.ui.listSeparator)]}
      leading={leading}
    >
      {outside && <p className="font-bold">{texts.outside}</p>}
      {children}
    </LectureCard>
  )
}
