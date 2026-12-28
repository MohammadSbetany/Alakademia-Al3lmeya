import { ButtonLink } from '@/components/ui/ButtonLink'
import { Fold } from '@/components/ui/Fold'
import { Link } from '@/components/ui/Link'
import type { getStudentRecord, Recorded, RecordMembership } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import type { EnrollmentTotals } from '@/lib/lectures'
import { ClassName } from './ClassName'
import { dayText } from './DateRange'
import { EnrollmentActions } from './EnrollmentActions'
import { MembershipActions } from './MembershipActions'
import { MembershipPeriod, StatusLabel } from './MembershipStatus'
import { RecitationForm } from './RecitationForm'
import { RecitationHistory } from './RecitationHistory'

const texts = messages.academics

type Attendance = Record<string, EnrollmentTotals>

type Props = {
  record: NonNullable<Awaited<ReturnType<typeof getStudentRecord>>>
  attendance: Attendance
  today: string
}

/** Everything about one student, for admin only (18.5) */
export function AcademicRecord({ record: { student, memberships, leftOut, recitations }, attendance, today }: Props) {
  const incomplete = [...new Set(leftOut.map((subject) => subject.studyYear))].sort()

  return (
    <>
      <div>
        <ButtonLink href={`/admin/students/${student.id}/subjects/add`} variant="secondary">
          {texts.new.addSubject}
        </ButtonLink>
      </div>
      {leftOut.length > 0 && (
        <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <h2 className="text-xl font-bold">{texts.leftOut}</h2>
          {incomplete.map((year) => (
            <p key={year} className="font-bold text-danger">
              {fillText(texts.pages.yearIncomplete, { studyYear: texts.studyYear[year] })}
            </p>
          ))}
          <ul className="flex flex-col gap-1">
            {leftOut.map((subject) => (
              <li key={subject.subjectId}>
                {subject.subject} · {texts.studyYear[subject.studyYear]} · {subject.className}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">{texts.pages.memberships}</h2>
        {memberships.length === 0 && <p className="text-muted">{texts.note.studentNoClasses}</p>}
        {memberships.map((membership) => (
          <Membership key={membership.controls.id} membership={membership} attendance={attendance} today={today} />
        ))}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">{texts.recitation.title}</h2>
        <RecitationHistory entries={recitations} today={today} />
        <RecitationForm studentId={student.id} today={today} />
      </section>
    </>
  )
}

function Membership({ membership, attendance, today }: {
  membership: RecordMembership
  attendance: Attendance
  today: string
}) {
  const { controls, enrollments, history, result } = membership

  return (
    <article className="rounded-xl border border-line bg-surface p-4">
      <Fold
        open={membership.open}
        summary={
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0">
              <ClassName of={membership.class} />
            </h3>
            <StatusLabel status={controls.status} />
          </div>
        }
      >
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-sm">
            {texts.kind[controls.kind]} · <MembershipPeriod {...controls} />
          </p>
          {result && <ResultLine record={result} />}
          {history.map((entry) => (
            <History key={entry.kind} entry={entry} />
          ))}
          <MembershipActions membership={controls} today={today} />
          {controls.kind === 'SUBJECT_ONLY' && controls.status === 'CURRENT' && (
            <p className="text-sm text-muted">{texts.note.subjectOnlyResult}</p>
          )}
          <ul className="flex flex-col gap-3 border-t border-line pt-3">
            {enrollments.length === 0 && <li className="text-muted">{texts.new.noSubjects}</li>}
            {enrollments.map((enrollment) => (
              <li key={enrollment.id} id={`subject-${enrollment.id}`} className="flex flex-col gap-1">
                <p>
                  <span className="font-bold">{enrollment.subject}</span>{' '}
                  {enrollment.earlier.length > 0 && <span className="text-sm font-bold">({texts.repeat})</span>}
                </p>
                <p className="text-sm">
                  {texts.semester[enrollment.semester]} · {texts.pages.enrollmentStatus[enrollment.status]} ·{' '}
                  {fillText(texts.pages.counted, { studyYear: texts.studyYear[enrollment.countedStudyYear] })} ·{' '}
                  {fillText(texts.pages.fromDay, { from: dayText(enrollment.startedOn) })}
                </p>
                {enrollment.earlier.length > 0 && (
                  <p className="text-sm text-muted">
                    {fillText(texts.pages.earlier, { names: enrollment.earlier.join(messages.ui.listSeparator) })}
                  </p>
                )}
                {enrollment.ended && <History entry={enrollment.ended} />}
                <AttendanceTotals
                  studentId={controls.studentId}
                  enrollment={enrollment}
                  totals={attendance[enrollment.id]}
                />
                <EnrollmentActions
                  studentId={controls.studentId}
                  enrollment={enrollment}
                  startedOn={enrollment.startedOn > controls.startedOn ? enrollment.startedOn : controls.startedOn}
                  today={today}
                />
              </li>
            ))}
          </ul>
        </div>
      </Fold>
    </article>
  )
}

/** 8.7 of the lectures spec: the numbers of every enrollment, and the way to its lectures */
function AttendanceTotals({ studentId, enrollment: { id, subject }, totals }: {
  studentId: string
  enrollment: { id: string; subject: string }
  totals: EnrollmentTotals | undefined
}) {
  const { counts, mistake } = totals ?? { counts: null, mistake: null }
  const lectures = messages.lectures
  const none = { present: 0, late: 0, absent: 0, notRecorded: 0 }
  return (
    <div>
      {(counts || !mistake) && <p className="text-sm">{fillText(lectures.totals, counts ?? none)}</p>}
      {mistake && (
        <p className="text-sm">
          {lectures.new.withMistake} · {fillText(lectures.totals, mistake)}
        </p>
      )}
      <Link
        href={`/admin/students/${studentId}/attendance?enrollment=${id}`}
        aria-label={`${lectures.page.attendance}: ${subject}`}
        className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
      >
        {lectures.page.attendance}
      </Link>
    </div>
  )
}

/** 14.1: the result of the year, with who recorded it */
export function ResultLine({ record: { result, by, day } }: { record: NonNullable<RecordMembership['result']> }) {
  return (
    <p className="rounded-lg bg-tint px-3 py-2 text-sm">
      <span className="block font-bold">
        {fillText(texts.pages.endedBy, { what: texts.status[result], date: dayText(day) })}
      </span>
      <span className="block">{by ? fillText(texts.pages.recordedBy, { name: by }) : texts.pages.automatic}</span>
    </p>
  )
}

/** 11.10: the exact action, the day, who recorded it and why. Only admin sees this */
function History({ entry: { kind, day, by, reason } }: { entry: Recorded }) {
  return (
    <p className="rounded-lg bg-tint px-3 py-2 text-sm">
      <span className="block font-bold">
        {fillText(texts.pages.endedBy, { what: texts.endKind[kind], date: dayText(day) })}
      </span>
      <span className="block">{by ? fillText(texts.pages.recordedBy, { name: by }) : texts.pages.automatic}</span>
      {reason && <span className="block">{fillText(texts.pages.reasonShown, { reason })}</span>}
    </p>
  )
}
