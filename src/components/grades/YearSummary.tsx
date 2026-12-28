'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { ClassPeriod } from '@/components/academics/ClassName'
import { TextLink } from '@/components/ui/TextLink'
import type { YearOutcome } from '@/lib/db/queries/year-outcome'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.grades

/** 10.13: what became of the students whose year ended with this release, with the ways to the lists */
export function YearSummary({ of }: { of: YearOutcome | null }) {
  const box = useRef<HTMLDivElement>(null)
  // It stands below the button, behind the navigation of a phone
  useEffect(() => {
    if (of) box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [of])
  return (
    <div ref={box} role="status" className="w-full scroll-my-24 empty:hidden">
      {of && <Summary of={of} />}
    </div>
  )
}

function Summary({ of: { moved, finished, waiting, staying, undecided, withInactive } }: { of: YearOutcome }) {
  const sum = moved.reduce((all, { count }) => all + count, 0)
  const waitingLink = <TextLink href={`/admin/waiting${withInactive ? '?inactive=1' : ''}`}>{messages.academics.page.waiting}</TextLink>
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      <h2 className="text-lg font-bold">{texts.yearSummary}</h2>
      <Part text={texts.movedUp} count={sum}>
        <ul className="flex flex-col gap-2">
          {moved.map(({ class: c, count }) => (
            <li key={c.id}>
              <TextLink href={`/admin/classes/${c.id}`}>{c.name}</TextLink>
              <span className="block text-sm text-muted">
                <ClassPeriod {...c} />
              </span>
              <span className="block text-sm text-muted">{fillText(messages.academics.pages.studentCount, { count })}</span>
            </li>
          ))}
        </ul>
      </Part>
      <Part text={texts.finishedLastYear} count={finished} />
      <Part text={texts.waitForClass} count={waiting.count}>
        <Lines lines={waiting.reasons.map(({ reason, count }) => [messages.academics.waiting[reason], count])} />
        {waitingLink}
      </Part>
      <Part text={texts.stayInYear} count={staying}>
        {waitingLink}
      </Part>
      <Part text={texts.waitForDecision} count={undecided.failed + undecided.automaticFailed}>
        <Lines lines={[[texts.failedSome, undecided.failed], [texts.automaticFailed, undecided.automaticFailed]]} />
        {undecided.failed > 0 && <p className="text-sm text-muted">{texts.decideHint}</p>}
        <TextLink href="/admin/grades/decisions">{texts.decisionsTitle}</TextLink>
      </Part>
    </div>
  )
}

/** Nothing for 0 */
function Part({ text, count, children }: { text: string; count: number; children?: ReactNode }) {
  if (count === 0) return null
  return (
    <div>
      <p className="font-bold">{fillText(text, { count })}</p>
      <div className="[&_a]:-ms-3">{children}</div>
    </div>
  )
}

function Lines({ lines }: { lines: [text: string, count: number][] }) {
  return (
    <ul className="text-sm text-muted">
      {lines.filter(([, count]) => count > 0).map(([text, count]) => (
        <li key={text}>{`${text}: ${count}`}</li>
      ))}
    </ul>
  )
}
