import { ClassName } from '@/components/academics/ClassName'
import { ShareText } from '@/components/share/ShareText'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import type { ClassView, ExamView } from '@/lib/ready-results'

const texts = messages.readyResults
const NOTE = 'rounded-lg border border-line bg-tint p-3'
const at = (text: string, time: Date) => fillText(text, { date: formatDate(time), time: formatTime(time) })

type Props = {
  exam: ExamView
  /** The class of the filter: only its message is shown, and it is open (1.4) */
  classId?: string
}

/** One ready exam with a message for each class (1.2). The file is only a link here (4.11) */
export function ReadyExam({ exam, classId }: Props) {
  const type = messages.exams.type[exam.type]
  const address = `/admin/ready-results/${exam.id}${classId ? `?class=${classId}` : ''}`
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-surface p-4 sm:p-5">
      <header>
        <h2 className="text-xl font-bold wrap-anywhere">{exam.subject}</h2>
        <p className="font-bold">{type}</p>
        <p className="text-sm text-muted">
          {messages.academics.semester[exam.semester]} · <bdi dir="ltr" className="whitespace-nowrap">{exam.year}</bdi>
        </p>
      </header>
      {exam.openMakeups > 0 && <p className={NOTE}>{fillText(texts.openMakeups, { count: exam.openMakeups })}</p>}
      <section className="flex flex-col gap-2">
        <h3 className="font-bold">{texts.answersFile}</h3>
        {exam.correctedAt && <p className={NOTE}>{at(texts.corrected, exam.correctedAt)}</p>}
        <div className="flex flex-col sm:items-start">
          <ButtonLink href={address} variant="secondary" label={`${texts.openAnswers}: ${exam.subject} - ${type}`}>
            {texts.openAnswers}
          </ButtonLink>
        </div>
      </section>
      <section>
        <h3 className="font-bold">{texts.messageTitle}</h3>
        <ul className="divide-y divide-line">
          {exam.classes.map((c) => <ClassMessage key={c.id} of={c} open={Boolean(classId)} />)}
        </ul>
      </section>
    </article>
  )
}

function ClassMessage({ of, open }: { of: ClassView; open: boolean }) {
  return (
    <li className="flex flex-col gap-2 py-3 last:pb-0">
      <ClassName of={of} />
      {of.changedAt && <p className={NOTE}>{at(texts.gradesChanged, of.changedAt)}</p>}
      {of.message === null ? <p>{texts.noFullMarks}</p> : (
        <details open={open}>
          <summary className="min-h-11 cursor-pointer content-center rounded-lg font-bold">{texts.openFull}</summary>
          {/* A new one for another text, so a note such as "copied" never stands under it */}
          <ShareText key={of.message} text={of.message} />
        </details>
      )}
    </li>
  )
}
