'use client'

import { useState, type ReactNode } from 'react'
import { cancelExamAction, publishExamAction, restoreExamAction, unpublishExamAction } from '@/app/actions/exams'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.exams
const labels = messages.examsNew

type Kind = 'publish' | 'unpublish' | 'cancel' | 'restore'

/** Publishing has no warnings, so its action takes no confirmation */
const ACTIONS = {
  unpublish: unpublishExamAction,
  cancel: cancelExamAction,
  restore: restoreExamAction,
}

/** What the dialog of 9.5 shows, with the dates as texts */
export type PublishSummary = {
  name: string
  classes: string
  start: string
  end: string
  duration: number | null
  questions: number
  points: string
  intro: number
  /** ISO, for "it starts at once" */
  startsAt: string | null
  /** The time of the server when it made this page. The clock of the phone can be wrong */
  now: string
}

type Props = {
  examId: string
  allowed: Record<Kind, boolean>
  summary: PublishSummary
  /** A restored exam is published when a student had started it (10.10) */
  started: boolean
}

export function ExamActions({ examId, allowed, summary, started }: Props) {
  const [openedAt] = useState(() => Date.now())
  const [asked, setAsked] = useState<{ kind: Kind; startsNow: boolean } | null>(null)
  const change = useChange<{ kind: Kind }, null>(
    ({ kind, confirmed }) => (kind === 'publish' ? publishExamAction({ examId }) : ACTIONS[kind]({ examId, confirmed })),
    () => {
      setAsked(null)
      announceSaved()
    }
  )

  const names: Record<Kind, string> = {
    publish: texts.action.publish,
    unpublish: texts.action.unpublish,
    cancel: texts.action.cancel,
    restore: texts.action.undo,
  }
  const description: Record<Kind, ReactNode> = {
    publish: (
      <div className="flex flex-col gap-2">
        <ul className="wrap-anywhere">
          <li className="font-bold">{summary.name}</li>
          <li>{`${labels.classes}: ${summary.classes}`}</li>
          <li>{`${labels.start}: ${summary.start}`}</li>
          <li>{`${labels.end}: ${summary.end}`}</li>
          <li>{`${labels.duration}: ${summary.duration ?? '—'}`}</li>
          <li>{fillText(messages.questionBankNew.count, { count: summary.questions })}</li>
          <li>{fillText(labels.totalPoints, { points: summary.points })}</li>
          {summary.intro > 0 && <li>{fillText(labels.introCount, { count: summary.intro })}</li>}
        </ul>
        {asked?.startsNow && <p className="font-bold text-danger">{texts.startsNow}</p>}
        <p>{labels.confirm.publish}</p>
      </div>
    ),
    unpublish: labels.confirm.unpublish,
    cancel: labels.confirm.cancel,
    restore: started ? labels.confirm.restorePublished : labels.confirm.restoreDraft,
  }

  function ask(kind: Kind) {
    change.back()
    const now = Date.parse(summary.now) + Date.now() - openedAt
    setAsked({ kind, startsNow: summary.startsAt !== null && Date.parse(summary.startsAt) <= now })
  }

  // "Undo" beside "back" would say nothing: in Arabic they are nearly one word
  const titles = { ...names, restore: labels.confirm.restoreTitle }
  const kinds = (Object.keys(names) as Kind[]).filter((kind) => allowed[kind])

  return (
    <>
      {kinds.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {kinds.map((kind) => (
            <Button
              key={kind}
              variant={kind === 'publish' ? 'primary' : 'secondary'}
              onClick={() => ask(kind)}
            >
              {names[kind]}
            </Button>
          ))}
        </div>
      )}
      {asked && (
        <ConfirmDialog
          open={change.groups.length === 0}
          title={titles[asked.kind]}
          description={description[asked.kind]}
          confirmLabel={titles[asked.kind]}
          danger={asked.kind === 'cancel'}
          pending={change.pending}
          error={change.error?.text}
          onConfirm={() => change.submit({ kind: asked.kind })}
          onClose={() => {
            change.back()
            setAsked(null)
          }}
        />
      )}
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        adminOnly={change.adminOnly}
        onConfirm={change.confirm}
        onBack={() => {
          change.back()
          setAsked(null)
        }}
      />
    </>
  )
}
