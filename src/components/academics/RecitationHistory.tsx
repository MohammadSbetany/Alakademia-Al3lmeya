'use client'

import { useState } from 'react'
import { cancelRecitationAction, changeRecitationAction } from '@/app/actions/recitations'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { Recitation, RecordRecitation } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { dayText } from './DateRange'
import { RecitationFields, type Values } from './RecitationFields'
import { useChange } from './use-change'

const texts = messages.academics

/** Every entry with who entered it, its old values, and the cancelled ones (16.11, 18.5). Admin only */
export function RecitationHistory({ entries, today }: { entries: RecordRecitation[]; today: string }) {
  if (entries.length === 0) return <p className="text-muted">{texts.new.noRecitation}</p>
  return (
    <ul className="flex flex-col gap-3">
      {entries.map((entry) => (
        <Entry key={entry.id} entry={entry} today={today} />
      ))}
    </ul>
  )
}

function Entry({ entry, today }: { entry: RecordRecitation; today: string }) {
  const { id, result, recitedOn, cancelled } = entry
  const title = fillText(texts.pages.endedBy, { what: texts.recitation[result], date: dayText(recitedOn) })
  const [asked, setAsked] = useState<'EDIT' | 'CANCEL' | null>(null)
  const [values, setValues] = useState<Values>({ result, recitedOn })
  const close = () => setAsked(null)
  const done = () => {
    close()
    announceSaved()
  }
  const edit = useChange<Values & { shown: Recitation }, null>(
    // Neither operation has warnings, so nothing is confirmed
    ({ result, recitedOn, shown }) => changeRecitationAction({ id, result, recitedOn, shown }),
    done
  )
  const cancel = useChange<{ id: string }, null>(({ id }) => cancelRecitationAction({ id }), done)

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="font-bold">{title}</p>
        {entry.inUse && <StatusBadge tone="positive">{texts.pages.entryInUse}</StatusBadge>}
        {cancelled && <StatusBadge tone="neutral">{texts.pages.entryCancelled}</StatusBadge>}
      </div>
      <p className="text-sm">{fillText(texts.pages.enteredBy, { name: entry.by, date: dayText(entry.enteredOn) })}</p>
      {entry.changes.map((change, index) => (
        <p key={index} className="rounded-lg bg-tint px-3 py-2 text-sm">
          {change.cancelled
            ? fillText(texts.pages.entryCancelledBy, { name: change.by, on: dayText(change.on) })
            : fillText(texts.pages.entryWas, {
                result: texts.recitation[change.result],
                date: dayText(change.recitedOn),
                name: change.by,
                on: dayText(change.on),
              })}
        </p>
      ))}
      {!cancelled && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            aria-label={fillText(texts.pages.actionsFor, { action: texts.pages.editEntry, name: title })}
            onClick={() => {
              edit.back()
              setValues({ result, recitedOn })
              setAsked('EDIT')
            }}
          >
            {texts.pages.editEntry}
          </Button>
          <Button
            variant="secondary"
            aria-label={fillText(texts.pages.actionsFor, { action: texts.pages.cancelEntry, name: title })}
            onClick={() => {
              cancel.back()
              setAsked('CANCEL')
            }}
          >
            {texts.pages.cancelEntry}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={asked === 'EDIT'}
        title={texts.pages.editEntry}
        description={title}
        confirmLabel={messages.ui.save}
        pending={edit.pending}
        error={edit.error?.text}
        onConfirm={() => edit.submit({ ...values, shown: { result, recitedOn } })}
        onClose={close}
      >
        <RecitationFields value={values} onChange={setValues} today={today} />
      </ConfirmDialog>
      <ConfirmDialog
        open={asked === 'CANCEL'}
        title={texts.pages.cancelEntry}
        description={`${title}. ${texts.pages.cancelEntryText}`}
        confirmLabel={texts.pages.cancelEntry}
        danger
        pending={cancel.pending}
        error={cancel.error?.text}
        onConfirm={() => cancel.submit({ id })}
        onClose={close}
      />
    </li>
  )
}
