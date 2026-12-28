import type { ReactNode } from 'react'
import { ClassName } from '@/components/academics/ClassName'
import { ShareText } from '@/components/share/ShareText'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import { answersFileName, type ClassView, type ExamView } from '@/lib/ready-results'
import { AnswersFile } from './AnswersFile'
import { ReplacedNote } from './ResultsWatch'

const texts = messages.readyResults
const NOTE = 'rounded-lg border border-line bg-tint p-3'
const at = (text: string, time: Date) => fillText(text, { date: formatDate(time), time: formatTime(time) })
const typeOf = ({ type }: ExamView) => messages.exams.type[type]

const nameOf = (exam: ExamView) => [exam.subject, typeOf(exam), messages.academics.semester[exam.semester], exam.year, ...exam.classes.map((c) => c.name)].join(messages.ui.listSeparator)

/** One exam of the list. Its file is only a link (4.11). `classId`: the filter shows only this class, already open (1.4) */
export function ReadyExam({ exam, classId }: { exam: ExamView; classId?: string }) {
  const address = `/admin/ready-results/${exam.id}${classId ? `?class=${classId}` : ''}`
  return (
    <Card exam={exam} title={<h2 className="text-xl font-bold wrap-anywhere">{exam.subject}</h2>}>
      <FileSection exam={exam} title="h3">
        <div className="flex flex-col sm:items-start">
          <ButtonLink href={address} variant="secondary" label={`${texts.openAnswers}: ${nameOf(exam)}`}>
            {texts.openAnswers}
          </ButtonLink>
        </div>
      </FileSection>
      <Messages exam={exam} title="h3" open={Boolean(classId)} />
    </Card>
  )
}

/** The page of one exam, with its file. The messages are closed and above it, because the file can have 280 pages */
export function ReadyExamWithFile({ exam }: { exam: ExamView }) {
  return (
    <Card exam={exam} title={<h1 className="text-2xl font-bold wrap-anywhere">{exam.subject}</h1>}>
      <Messages exam={exam} title="h2" open={false} />
      <FileSection exam={exam} title="h2">
        <AnswersFile examId={exam.id} mark={exam.answersMark} name={answersFileName(exam)} />
      </FileSection>
    </Card>
  )
}

function Card({ exam, title, children }: { exam: ExamView; title: ReactNode; children: ReactNode }) {
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-surface p-4 sm:p-5">
      <header>
        {title}
        <p className="font-bold">{typeOf(exam)}</p>
        <p className="text-sm text-muted">
          {messages.academics.semester[exam.semester]} · <bdi dir="ltr" className="whitespace-nowrap">{exam.year}</bdi>
        </p>
      </header>
      <ReplacedNote mark={exam.mark} />
      {exam.openMakeups > 0 && <p className={NOTE}>{fillText(texts.openMakeups, { count: exam.openMakeups })}</p>}
      {children}
    </article>
  )
}

/** The level of the titles of the two parts, under the title of the exam */
type Level = 'h2' | 'h3'

function FileSection({ exam, title: Title, children }: { exam: ExamView; title: Level; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <Title className="font-bold">{texts.answersFile}</Title>
      {exam.correctedAt && <p className={NOTE}>{at(texts.corrected, exam.correctedAt)}</p>}
      {children}
    </section>
  )
}

/** One message for each class (1.2) */
function Messages({ exam, title: Title, open }: { exam: ExamView; title: Level; open: boolean }) {
  return (
    <section>
      <Title className="font-bold">{texts.messageTitle}</Title>
      <ul className="divide-y divide-line">
        {exam.classes.map((c) => <ClassMessage key={c.id} of={c} name={[exam.subject, typeOf(exam), c.name, messages.academics.studyYear[c.studyYear], c.year.name].join(messages.ui.listSeparator)} open={open} />)}
      </ul>
    </section>
  )
}

function ClassMessage({ of, name, open }: { of: ClassView; name: string; open: boolean }) {
  return (
    <li className="flex flex-col gap-2 py-3 last:pb-0">
      <ClassName of={of} />
      {of.changedAt && <p className={NOTE}>{at(texts.gradesChanged, of.changedAt)}</p>}
      {of.message === null ? <p>{texts.noFullMarks}</p> : (
        <details open={open}>
          <summary className="min-h-11 cursor-pointer content-center rounded-lg font-bold" aria-label={`${texts.openFull}: ${name}`}>{texts.openFull}</summary>
          {/* A new one for another text, so a note such as "copied" never stands under it */}
          <ShareText key={of.message} text={of.message} name={name} />
        </details>
      )}
    </li>
  )
}
