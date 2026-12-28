'use client'

import { useState } from 'react'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import type { DecisionRow } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'
import { TriedMessage, TryAgain, type Tried } from './TryAgain'

const texts = messages.grades

type Props = { rows: DecisionRow[]; page: number; pages: number }

/** 10.6: the students, each with the failed subjects and the way to the result */
export function Decisions({ rows, page, pages }: Props) {
  const [tried, setTried] = useState<Tried | null>(null)
  return (
    <>
      <TriedMessage tried={tried} waitingLink />
      {rows.length === 0 ? (
        <EmptyNote text={messages.academics.new.nothingFound} hint={messages.emptyHint.decisions} />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((row) => (
            <li key={row.studentId} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
              <div>
                <h2 className="font-bold break-words">{row.name}</h2>
                <p className="text-sm break-words text-muted">{row.className}</p>
              </div>
              {row.failed.length > 0 && (
                <div>
                  <h3 className="text-sm font-bold">{texts.failedSubjects}</h3>
                  <ul className="divide-y divide-line">
                    {row.failed.map((subject) => (
                      <li key={subject.enrollmentId} className="flex flex-wrap items-center justify-between gap-x-3 py-2">
                        <span className="min-w-0 break-words">
                          {subject.subject}
                          <span className="block text-sm text-muted">
                            {messages.academics.semester[subject.semester]} · <bdi dir="ltr">{subject.year}</bdi>
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <bdi className="font-bold">{subject.grade}</bdi>
                          <StatusBadge tone="neutral">{texts.failed}</StatusBadge>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {row.automaticFailed && (
                <div className="flex flex-col items-start gap-2 rounded-lg bg-tint px-3 py-2">
                  <p className="font-bold">{texts.automaticFailed}</p>
                  <TryAgain studentId={row.studentId} name={row.name} onTried={setTried} />
                </div>
              )}
              <div className="-ms-3 flex flex-wrap">
                <TextLink href={`/admin/classes/${row.classId}/results`} label={`${texts.recordResult}: ${row.name}`}>{texts.recordResult}</TextLink>
                <TextLink href={`/admin/students/${row.studentId}`} label={`${messages.academics.pages.record}: ${row.name}`}>{messages.academics.pages.record}</TextLink>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} pages={pages} href={(number) => `/admin/grades/decisions?page=${number}`} />
    </>
  )
}
