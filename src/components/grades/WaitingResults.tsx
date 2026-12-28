'use client'

import { useEffect, useRef, useState } from 'react'
import { decideResultAction } from '@/app/actions/grades'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import type { ShownResult, WaitingResult } from '@/lib/db/queries/grade-pages'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.grades

type Props = { rows: WaitingResult[]; page: number; pages: number }

/** 7.5: one card for each result, with the two decisions */
export function WaitingResults({ rows, page, pages }: Props) {
  // Above the cards, because the card of a decided result goes away
  const [saved, setSaved] = useState(false)
  // The buttons went with the card, so the keyboard goes to the message and not to the start of the page
  const message = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (saved) message.current?.focus()
  }, [saved])
  return (
    <>
      <p ref={message} tabIndex={-1} role="status" className="font-bold text-primary empty:hidden">
        {saved ? texts.decisionSaved : ''}
      </p>
      {rows.length === 0 ? (
        <EmptyNote text={messages.academics.new.nothingFound} hint={messages.emptyHint.results} />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((row) => (
            <Result key={`${row.enrollmentId} ${row.examId} ${row.key}`} row={row} onDecided={setSaved} />
          ))}
        </ul>
      )}
      <Pagination page={page} pages={pages} href={(number) => `/admin/grades/results?page=${number}`} />
    </>
  )
}

function Result({ row, onDecided }: { row: WaitingResult; onDecided: (saved: boolean) => void }) {
  const [use, setUse] = useState(true)
  const change = useChange<{ enrollmentId: string; examId: string; use: boolean; result: string }, null>(decideResultAction, () =>
    onDecided(true)
  )
  const decide = (next: boolean) => {
    setUse(next)
    onDecided(false)
    change.submit({ enrollmentId: row.enrollmentId, examId: row.examId, use: next, result: row.key })
  }
  const label = (action: string) => fillText(texts.actionFor, { action, part: [row.name, row.subject, row.exam].join(messages.ui.listSeparator) })

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-col items-start">
        <h2 className="font-bold break-words">{row.name}</h2>
        {!row.active && <StatusBadge tone="neutral">{messages.academics.inactive}</StatusBadge>}
        <p className="text-sm break-words text-muted">{row.className}</p>
        {row.oldClass && <p className="my-1 rounded-lg bg-tint px-3 py-1 text-sm font-bold">{texts.oldClassResult}</p>}
        <p className="break-words">
          {row.subject} · {row.exam}
        </p>
        <p className="text-sm text-muted">
          {messages.academics.semester[row.semester]} · <bdi dir="ltr">{row.year}</bdi>
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3">
        <Grade title={texts.inUse} of={row.inUse} />
        <Grade title={texts.newGrade} of={row.result} />
      </dl>
      <div className="-ms-3">
        <TextLink href={`/admin/grades/enrollments/${row.enrollmentId}`} label={label(texts.history)}>{texts.history}</TextLink>
      </div>
      <ErrorMessage>{change.error?.text}</ErrorMessage>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button pending={change.pending && use} disabled={change.pending && !use} aria-label={label(texts.useResult)} onClick={() => decide(true)}>
          {texts.useResult}
        </Button>
        <Button
          variant="secondary"
          pending={change.pending && !use}
          disabled={change.pending && use}
          aria-label={label(texts.keepGrade)}
          onClick={() => decide(false)}
        >
          {texts.keepGrade}
        </Button>
      </div>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </li>
  )
}

function Grade({ title, of }: { title: string; of: ShownResult | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted">{title}</dt>
      <dd>
        {of ? (
          <>
            <bdi className="text-lg font-bold">{fillText(texts.outOf, { grade: of.grade, max: of.max })}</bdi>
            <span className="block text-sm text-muted">
              {texts.source[of.source]}: <bdi>{of.points}</bdi>
            </span>
          </>
        ) : (
          texts.noGrade
        )}
      </dd>
    </div>
  )
}
