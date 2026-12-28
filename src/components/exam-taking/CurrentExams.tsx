import { DashboardSection } from '@/components/layout/DashboardSection'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { Link } from '@/components/ui/Link'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { OwnExam } from '@/lib/db/queries/own-exams'
import { fillText, formatDate, formatDateTime, formatTime, messages } from '@/lib/i18n'
import { examTitle } from './OwnExam'

const t = messages.examTaking
const n = messages.examTakingNew
const texts = messages.dashboard

/** What is special about the exam (1.5) */
function Marks({ exam }: { exam: OwnExam }) {
  if (!exam.makeupId && exam.type !== 'DEMO') return null
  return (
    <span className="flex flex-wrap gap-2">
      {exam.makeupId && <StatusBadge tone="neutral">{t.makeup}</StatusBadge>}
      {exam.type === 'DEMO' && <StatusBadge tone="neutral">{t.demo}</StatusBadge>}
    </span>
  )
}

/** The exams that the student can start now, at the top of the main page. The button opens the page of the exam, with its rules */
export function OpenExams({ exams }: { exams: OwnExam[] }) {
  return exams.map((exam) => {
    const title = examTitle(exam)
    // A demo exam is often open for weeks, and nobody loses a grade in it
    const isDemo = exam.type === 'DEMO'
    return (
      <section
        key={exam.id}
        aria-label={`${texts.openExam}: ${title}`}
        className={`flex flex-col gap-3 rounded-xl bg-surface p-4 ${isDemo ? 'border border-line' : 'border-2 border-primary'}`}
      >
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-bold">{texts.openExam}</h2>
          <p className="wrap-anywhere">{title}</p>
          <Marks exam={exam} />
          <p>{fillText(messages.examLink.ends, { date: formatDate(exam.endsAt), time: formatTime(exam.endsAt) })}</p>
          <p>{n.duration}: {fillText(n.minutes, { count: exam.durationMinutes })}</p>
        </div>
        {/* On a computer as wide as its text */}
        <div className="flex flex-col sm:items-start">
          <ButtonLink href={`/exams/${exam.id}`} variant={isDemo ? 'secondary' : 'primary'} label={`${t.start}: ${title}`}>
            {t.start}
          </ButtonLink>
        </div>
      </section>
    )
  })
}

/** The nearest exam that has not started. The whole card is the link */
export function NextExam({ exam }: { exam: OwnExam }) {
  return (
    <DashboardSection title={texts.nextExam}>
      <Link href={`/exams/${exam.id}`} className="flex min-w-0 flex-col gap-1 rounded-xl border border-line bg-surface p-4 hover:bg-tint">
        <span className="font-bold wrap-anywhere text-primary">{examTitle(exam)}</span>
        <Marks exam={exam} />
        <span>{n.startsAt}: {formatDateTime(exam.startsAt)}</span>
      </Link>
    </DashboardSection>
  )
}
