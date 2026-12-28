import { ButtonLink } from '@/components/ui/ButtonLink'
import { formatSlot, messages } from '@/lib/i18n'
import type { TeacherLecture } from '@/lib/lectures'
import { LectureCard } from './LectureCard'

const texts = messages.lectures

/** One lecture of a teacher, on the list and on the main page. `today`: the attendance can be recorded only today */
export function TeacherLectureCard({ lecture, today }: { lecture: TeacherLecture; today: boolean }) {
  const { id, subject, classes, state } = lecture
  // 9.3: a lecture of today that has started and takes place
  const open = today && state !== 'NOT_STARTED' && state !== 'CANCELLED'
  const missing = state === 'NOT_RECORDED' || state === 'PARTLY'

  return (
    <LectureCard
      title={subject}
      href={`/teacher/lectures/${id}`}
      slot={lecture}
      badge={{ text: texts.state[state], positive: state === 'RECORDED' }}
      lines={[classes.join(messages.ui.listSeparator)]}
    >
      {open && (
        <div className="flex flex-col items-start gap-1 pt-1">
          {missing && <p className="font-bold text-primary">{texts.recordToday}</p>}
          {/* Two lectures of one day can have the same subject */}
          <ButtonLink
            href={`/teacher/lectures/${id}`}
            label={`${texts.action.record}: ${[subject, formatSlot(lecture)].join(messages.ui.listSeparator)}`}
          >
            {texts.action.record}
          </ButtonLink>
        </div>
      )}
    </LectureCard>
  )
}
