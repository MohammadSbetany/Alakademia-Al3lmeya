import { ButtonLink } from '@/components/ui/ButtonLink'
import { TextLink } from '@/components/ui/TextLink'
import { hebronNow } from '@/lib/academics/calendar'
import { examsPath, type getAttemptList, type getExamPage } from '@/lib/exams'
import { fillText, formatDate, formatDateTime, formatTime, messages } from '@/lib/i18n'
import { ExamActions } from './ExamActions'
import { AttemptList } from './AttemptList'
import { examName, ExamPlace, ExamState, ExamTimes } from './ExamCard'
import { ExamLink } from './ExamLink'
import { ExamQuestions } from './ExamQuestions'
import { IntroForm } from './IntroForm'
import { IntroList } from './IntroList'
import { Makeups } from './Makeups'
import { ExamSettings } from './ExamSettings'

const texts = messages.exams
const labels = messages.examsNew

const fields = (moment: Date | null) => (moment ? hebronNow(moment) : { day: '', time: '' })

/** The page of one exam, for admin and for the teachers of its offering */
export function ExamContent({ area, exam, attempts }: {
  area: 'admin' | 'teacher'
  exam: NonNullable<Awaited<ReturnType<typeof getExamPage>>>
  attempts: Awaited<ReturnType<typeof getAttemptList>>
}) {
  const { id, type, state, started, release, intro, percentage } = exam
  const isAdmin = area === 'admin'
  const cancelled = state === 'CANCELLED'
  const draft = state === 'DRAFT'
  /** 10.1: after the first start only admin changes an exam */
  const canEdit = !cancelled && (isAdmin || !started)
  const datesEditable = isAdmin || type === 'DEMO'
  /** Before the publishing the questions are the work, and nobody can start: the attempts stand below them */
  const unused = draft && !started
  const attemptList = <AttemptList area={area} examId={id} data={attempts} />

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div className="flex flex-col gap-2">
        <div className="-ms-3 -mb-2">
          <TextLink href={examsPath(area)}>{labels.allExams}</TextLink>
        </div>
        <h1 className="text-2xl font-bold wrap-anywhere">{examName(exam)}</h1>
        <div>
          <ExamState state={state} />
        </div>
        <ExamPlace {...exam} />
        {/* 9.4, as beside a lecture */}
        {isAdmin && exam.outside && <p className="font-bold">{labels.outsideSemester}</p>}
        {type !== 'DEMO' && (
          <p>
            {labels.percentage}: <bdi dir="ltr">{percentage}%</bdi>
          </p>
        )}
        {release && (
          <p className="font-bold">
            {release.undecided > 0
              ? fillText(texts.releaseWaits, { count: release.undecided })
              : fillText(texts.releaseAt, { date: formatDate(release.at), time: formatTime(release.at) })}
          </p>
        )}
        {started && <p className="font-bold">{labels.started}</p>}
        {intro.length > 0 && <p>{fillText(labels.introCount, { count: intro.length })}</p>}
        {/* exam-taking 17.2 */}
        {state === 'RUNNING' && (
          <ExamLink examId={id} name={exam.name ?? texts.type[type]} subject={exam.subject} endsAt={exam.endsAt!.toISOString()} />
        )}
      </div>

      <section aria-labelledby="settings" className="flex flex-col gap-3">
        <h2 id="settings" className="text-xl font-bold">
          {labels.settings}
        </h2>
        {/* What this person cannot change is text */}
        {(!canEdit || !datesEditable) && (
          <p className="rounded-xl border border-line bg-surface p-4">
            <ExamTimes {...exam} />
            {!canEdit &&
              ([['shuffleQuestions', exam.shuffleQuestions], ['shuffleOptions', exam.shuffleOptions]] as const).map(
                ([key, on]) => on && <span key={key} className="block">{texts[key]}</span>
              )}
          </p>
        )}
        {canEdit && (
          <ExamSettings
            key={id}
            examId={id}
            datesEditable={datesEditable}
            saved={{
              name: exam.name,
              start: fields(exam.startsAt),
              end: fields(exam.endsAt),
              duration: exam.durationMinutes?.toString() ?? '',
              shuffleQuestions: exam.shuffleQuestions,
              shuffleOptions: exam.shuffleOptions,
            }}
          />
        )}
        <ExamActions
          examId={id}
          started={started}
          allowed={{
            publish: canEdit && draft,
            unpublish: canEdit && !draft && !started,
            // 10.8
            cancel: !cancelled && (isAdmin || (type === 'DEMO' && !started)),
            restore: cancelled && isAdmin,
          }}
          summary={{
            name: examName(exam),
            classes: exam.classes.join(messages.ui.listSeparator),
            start: exam.startsAt ? formatDateTime(exam.startsAt) : '—',
            end: exam.endsAt ? formatDateTime(exam.endsAt) : '—',
            duration: exam.durationMinutes,
            questions: exam.questionCount,
            points: exam.totalPoints,
            intro: intro.length,
            startsAt: exam.startsAt?.toISOString() ?? null,
            now: new Date().toISOString(),
          }}
        />
      </section>

      <Makeups area={area} exam={exam} />

      {!unused && attemptList}

      <div className="flex flex-wrap gap-3">
        {canEdit && <ButtonLink href={`/${area}/exams/${id}/questions/add`}>{labels.addQuestions}</ButtonLink>}
        <ButtonLink href={`/${area}/exams/${id}/preview`} variant="secondary">
          {texts.action.preview}
        </ButtonLink>
      </div>
      <ExamQuestions
        area={area}
        examId={id}
        subjectId={exam.subjectId}
        started={started}
        otherInBank={exam.otherInBank}
        questions={exam.questions}
        totalPoints={exam.totalPoints}
        canEdit={canEdit}
      />

      {unused && attemptList}

      {/* 16.1: only admin changes the questions before the exam. A cancelled exam takes no change */}
      {attempts.introAnswers && (
        <div>
          <ButtonLink href={`/admin/exams/${id}/intro-answers`} variant="secondary">
            {messages.examTakingNew.introAnswers}
          </ButtonLink>
        </div>
      )}
      {isAdmin && !cancelled ? <IntroForm key={id} examId={id} intro={intro} /> : <IntroList questions={intro} />}
    </main>
  )
}
