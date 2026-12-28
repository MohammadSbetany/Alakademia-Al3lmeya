'use client'

import { useState } from 'react'
import { changeSemesterRecitationAction } from '@/app/actions/semester-recitations'
import { dayText } from '@/components/academics/DateRange'
import { RecitationFields, type Values } from '@/components/academics/RecitationFields'
import { useChange } from '@/components/academics/use-change'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { hebronDay } from '@/lib/academics/calendar'
import type { RecitationEntry } from '@/lib/db/queries/semester-recitations'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.semesterRecitation
const academics = messages.academics.pages
type Seen = { result: Values['result'] & string; recitedOn: string }

/** Every entry of one student in this semester, with its old values and the cancelled ones (11.9). Admin only */
export function SemesterRecitationHistory({ name, entries, today }: { name: string; entries: RecitationEntry[]; today: string }) {
  if (entries.length === 0) return null
  return (
    <details>
      <summary
        aria-label={`${texts.history} (${entries.length}): ${name}`}
        className="min-h-11 cursor-pointer content-center text-sm font-bold text-primary"
      >
        {texts.history} ({entries.length})
      </summary>
      <ul className="flex flex-col gap-2">
        {entries.map((entry) => (
          <Entry key={entry.id} name={name} entry={entry} today={today} />
        ))}
      </ul>
    </details>
  )
}

function Entry({ name, entry, today }: { name: string; entry: RecitationEntry; today: string }) {
  const { id, result, recitedOn, cancelled } = entry
  const title = fillText(academics.endedBy, { what: texts[result], date: dayText(recitedOn) })
  const [asked, setAsked] = useState<'EDIT' | 'CANCEL' | null>(null)
  const [values, setValues] = useState<Values>({ result, recitedOn })
  /** What the dialog showed when it opened */
  const [seen, setSeen] = useState<Seen>({ result, recitedOn })
  const close = () => setAsked(null)
  const change = useChange<{ seen: Seen; result: Seen['result'] | null; recitedOn: string }, null>(
    // The operation has no warnings, and its schema takes no other field
    ({ seen, result, recitedOn }) => changeSemesterRecitationAction({ id, seen, result, recitedOn }),
    () => {
      close()
      announceSaved()
    }
  )
  const ask = (next: 'EDIT' | 'CANCEL') => {
    change.back()
    setSeen({ result, recitedOn })
    setValues({ result, recitedOn })
    setAsked(next)
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="font-bold">{title}</p>
        {cancelled && <StatusBadge tone="neutral">{academics.entryCancelled}</StatusBadge>}
      </div>
      <p>{fillText(academics.enteredBy, { name: entry.recordedBy, date: dayText(hebronDay(entry.recordedAt)) })}</p>
      {entry.changes.map((old, index) => (
        <p key={index} className="rounded-lg bg-tint px-3 py-2">
          {old.cancelled
            ? fillText(academics.entryCancelledBy, { name: old.by, on: dayText(hebronDay(old.at)) })
            : fillText(academics.entryWas, {
                result: texts[old.result],
                date: dayText(old.recitedOn),
                name: old.by,
                on: dayText(hebronDay(old.at)),
              })}
        </p>
      ))}
      {!cancelled && (
        <div className="flex flex-wrap gap-2">
          {(['EDIT', 'CANCEL'] as const).map((next) => {
            const label = next === 'EDIT' ? academics.editEntry : academics.cancelEntry
            return (
              <Button
                key={next}
                variant="secondary"
                aria-label={fillText(academics.actionsFor, { action: label, name: `${name} (${title})` })}
                onClick={() => ask(next)}
              >
                {label}
              </Button>
            )
          })}
        </div>
      )}
      <ConfirmDialog
        open={asked === 'EDIT'}
        title={academics.editEntry}
        description={`${name}: ${title}`}
        confirmLabel={messages.ui.save}
        pending={change.pending}
        error={change.error?.text}
        onConfirm={() => values.result && change.submit({ seen, result: values.result, recitedOn: values.recitedOn })}
        onClose={close}
      >
        <RecitationFields value={values} onChange={setValues} today={today} />
      </ConfirmDialog>
      <ConfirmDialog
        open={asked === 'CANCEL'}
        title={academics.cancelEntry}
        description={`${name}: ${title}. ${texts.confirmCancel}`}
        confirmLabel={academics.cancelEntry}
        danger
        pending={change.pending}
        error={change.error?.text}
        onConfirm={() => change.submit({ seen, result: null, recitedOn: seen.recitedOn })}
        onClose={close}
      />
    </li>
  )
}
