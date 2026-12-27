import { ClassName } from '@/components/ready-results/ClassName'
import { ShareText } from '@/components/share/ShareText'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import { answersFileName, type ExamView } from '@/lib/ready-results'
import { whatsAppAddress } from '@/lib/share'
import { AnswersFile } from './AnswersFile'
import { ReplacedNote } from './ResultsWatch'

const texts = messages.readyResults
const NOTE = 'rounded-lg border border-line border-s-4 border-s-focus bg-tint p-3'
const at = (text: string, time: Date) => fillText(text, { date: formatDate(time), time: formatTime(time) })

/** One ready exam. `open`: the page of this exam, with its file. In the list the file is only a link (4.11) */
export function ReadyExam({ exam, open, openMessages }: { exam: ExamView; open: boolean; openMessages: boolean }) {
  const Title = open ? 'h1' : 'h2', name = `${exam.subject} - ${messages.exams.type[exam.type]}`
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-surface p-4 sm:p-5">
      <header>
        <Title className="text-xl font-bold">{exam.subject}</Title>
        <p>{messages.exams.type[exam.type]}</p>
        <p className="text-sm text-muted">{messages.academics.semester[exam.semester]} · <bdi dir="ltr" className="whitespace-nowrap">{exam.year}</bdi></p>
      </header>
      <ReplacedNote mark={exam.mark} />
      {exam.openMakeups > 0 && <p className={NOTE}>{fillText(texts.openMakeups, { count: exam.openMakeups })}</p>}
      <section className="flex flex-col gap-3">
        <h3 className="font-bold">{texts.answersFile}</h3>
        {exam.correctedAt && <p className={NOTE}>{at(texts.corrected, exam.correctedAt)}</p>}
        {open ? <AnswersFile examId={exam.id} mark={exam.answersMark} name={answersFileName(exam)} />
          : <div><ButtonLink href={`/admin/ready-results/${exam.id}`} variant="secondary" label={`${texts.openAnswers} - ${name}`}>{texts.openAnswers}</ButtonLink></div>}
      </section>
      <section className="flex flex-col gap-3">
        <h3 className="font-bold">{texts.messageTitle}</h3>
        <ul className="flex flex-col gap-3">
          {exam.classes.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 rounded-lg border border-line p-3">
              <ClassName of={c} />
              {c.changedAt && <p className={NOTE}>{at(texts.gradesChanged, c.changedAt)}</p>}
              {c.message === null ? <p>{texts.noFullMarks}</p> : (
                <details open={openMessages}>
                  <summary className="flex min-h-11 cursor-pointer items-center font-bold text-primary underline underline-offset-4">{texts.openFull}</summary>
                  <ShareText key={c.message} text={c.message} address={whatsAppAddress(c.message)} />
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>
    </article>
  )
}
