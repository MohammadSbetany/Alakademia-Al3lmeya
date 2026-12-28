'use client'

import { useState } from 'react'
import { setHiddenAction } from '@/app/actions/question-bank'
import { setReportsClosedAction } from '@/app/actions/question-reports'
import { useChange } from '@/components/academics/use-change'
import { QuestionCard } from '@/components/question-bank/QuestionCard'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { TextLink } from '@/components/ui/TextLink'
import type { ReportEntry as Entry, ReportView, SeenQuestion } from '@/lib/db/queries/question-reports'
import { fillText, formatDate, messages } from '@/lib/i18n'

const t = messages.questionReports
const n = messages.practiceNew
/** The action takes no more at once. The rest stays open */
const MOST = 1000

/** The options of admin have no keys: the right one is named by its place */
const card = (question: SeenQuestion) =>
  ({ text: question.text, options: question.options, optionKeys: [0, 1, 2, 3], correctKey: question.correct })

/** 6.2 to 6.6: one question with its reports */
export function ReportEntry({ entry, closed }: { entry: Entry; closed: boolean }) {
  const { questionId, subjectId, subject, difficulty, hidden, open, reports } = entry
  const [asked, setAsked] = useState<'close' | 'hide' | null>(null)
  const done = () => {
    setAsked(null)
    announceSaved()
  }
  const review = useChange<{ reportIds: string[]; closed: boolean }, null>(
    ({ reportIds, closed }) => setReportsClosedAction({ questionId, reportIds, closed }),
    done
  )
  const hide = useChange<{ hidden: boolean }, null>(
    ({ hidden }) => setHiddenAction({ id: questionId, hidden }),
    done
  )
  /** For screen readers: many questions of one subject have the same buttons */
  const label = (action: string, more = '') => `${action}: ${[subject, entry.text.slice(0, 80), more].filter(Boolean).join(messages.ui.listSeparator)}`
  const seen = reports.slice(0, MOST).map(({ id }) => id)
  const ask = (which: 'close' | 'hide') => {
    review.back()
    hide.back()
    setAsked(which)
  }
  const current = asked === 'close' ? review : hide
  const action = asked === 'close' ? t.action.close : messages.questionBank.action.hide

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <h2 className="text-lg font-bold wrap-anywhere">{subject}</h2>
      <p className="text-muted">{fillText(n.openCount, { count: open })}</p>
      <QuestionCard question={{ ...card(entry), difficulty, hidden }} />
      {closed ? (
        groups(reports).map((group) => (
          <section key={group.key} className="flex flex-col gap-3 border-t border-line pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold wrap-anywhere">
                {fillText(n.closedBy, { name: group.closedBy, date: formatDate(group.closedAt) })}
              </h3>
              <Button
                variant="secondary" pending={review.pending}
                aria-label={label(messages.exams.action.undo, fillText(n.closedBy, { name: group.closedBy, date: formatDate(group.closedAt) }))}
                onClick={() => review.submit({ reportIds: group.reports.slice(0, MOST).map(({ id }) => id), closed: false })}
              >
                {messages.exams.action.undo}
              </Button>
            </div>
            <Reports reports={group.reports} question={entry.text} />
          </section>
        ))
      ) : (
        <div className="border-t border-line pt-3">
          <Reports reports={reports} question={entry.text} />
        </div>
      )}
      {closed && <ErrorMessage>{review.error?.text}</ErrorMessage>}
      <div className="flex flex-wrap gap-3">
        {!closed && <Button aria-label={label(t.action.close)} onClick={() => ask('close')}>{t.action.close}</Button>}
        <ButtonLink href={`/admin/question-bank/${subjectId}/questions/${questionId}`} variant="secondary" label={label(t.action.edit)}>
          {t.action.edit}
        </ButtonLink>
        {!hidden && (
          <Button variant="secondary" aria-label={label(messages.questionBank.action.hide)} onClick={() => ask('hide')}>
            {messages.questionBank.action.hide}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={asked !== null}
        title={action}
        confirmLabel={action}
        description={asked === 'close' ? fillText(n.closeTitle, { count: seen.length }) : messages.examsNew.confirm.hideQuestion}
        pending={current.pending}
        error={current.error?.text}
        onConfirm={() => (asked === 'close' ? review.submit({ reportIds: seen, closed: true }) : hide.submit({ hidden: true }))}
        onClose={() => setAsked(null)}
      />
    </article>
  )
}

/** Those that were closed together, the latest first: "undo" opens exactly these */
function groups(reports: ReportView[]) {
  const found = new Map<string, { key: string; closedAt: Date; closedBy: string; reports: ReportView[] }>()
  for (const report of reports) {
    const { closedAt, closedBy } = report
    if (!closedAt || !closedBy) continue
    const key = `${closedAt.getTime()} ${closedBy}`
    const group = found.get(key) ?? { key, closedAt, closedBy, reports: [] }
    group.reports.push(report)
    found.set(key, group)
  }
  return [...found.values()].sort((a, b) => b.closedAt.getTime() - a.closedAt.getTime())
}

function Reports({ reports, question }: { reports: ReportView[]; question: string }) {
  return (
    <ul className="flex flex-col gap-3">
      {reports.map((report) => (
        <li key={report.id} className="flex flex-col gap-1 rounded-lg border border-line bg-page p-3">
          <p className="text-sm text-muted wrap-anywhere">
            <bdi>{report.student}</bdi>
            {messages.ui.listSeparator}
            {formatDate(report.createdAt)}
          </p>
          {/* 6.8: plain text */}
          <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">{report.text}</p>
          {report.examId && (
            <div className="flex flex-wrap items-center gap-x-1">
              <p>{n.fromExam}</p>
              <TextLink href={`/admin/exams/${report.examId}`} label={`${n.toExam}: ${[report.student, question.slice(0, 80)].join(messages.ui.listSeparator)}`}>{n.toExam}</TextLink>
            </div>
          )}
          {report.seen && (
            <>
              {/* An exam can have had another version from the start */}
              <p className="font-bold">{report.examId ? n.otherInExam : t.edited}</p>
              <details>
                <summary className="min-h-11 cursor-pointer content-center rounded-lg font-bold">{n.reportedText}</summary>
                <QuestionCard question={{ ...card(report.seen), hidden: false }} />
              </details>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
