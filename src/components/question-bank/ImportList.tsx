'use client'

import { useEffect, useRef, useState } from 'react'
import { hideImportAction } from '@/app/actions/question-import'
import { useChange } from '@/components/academics/use-change'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { fillText, messages } from '@/lib/i18n'

export type ShownImport = {
  id: string
  fileName: string
  /** Already as text */
  date: string
  admin: string
  count: number
  visible: number
}

const labels = messages.examsNew.imports
const hide = messages.questionImport.action.hide

export function ImportList({ subjectId, imports }: { subjectId: string; imports: ShownImport[] }) {
  if (imports.length === 0) {
    return (
      <EmptyNote
        text={messages.questionImportNew.empty} hint={messages.emptyHint.import}
        href={`/admin/question-bank/${subjectId}/import`} link={messages.questionImport.action.open}
      />
    )
  }
  return (
    <ul className="flex flex-col gap-3">
      {imports.map((row) => (
        <Row key={row.id} row={row} />
      ))}
    </ul>
  )
}

function Row({ row }: { row: ShownImport }) {
  const [asked, setAsked] = useState(false)
  const change = useChange<{ importId: string }, unknown>(
    ({ importId }) => hideImportAction({ importId }),
    () => {
      setAsked(false)
      announceSaved()
    }
  )
  // After hiding, the button is gone. The keyboard goes to the name of the file, and not to the start of the page
  const title = useRef<HTMLHeadingElement>(null)
  const confirmed = useRef(false)
  useEffect(() => {
    if (!confirmed.current || asked || row.visible > 0) return
    confirmed.current = false
    title.current?.focus()
  }, [asked, row.visible])

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <h2 ref={title} tabIndex={-1} className="text-lg font-bold wrap-anywhere">
        <bdi>{row.fileName}</bdi>
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3">
        <dt className="text-muted">{labels.date}</dt>
        <dd>{row.date}</dd>
        <dt className="text-muted">{labels.admin}</dt>
        <dd className="wrap-anywhere">{row.admin}</dd>
        <dt className="text-muted">{labels.count}</dt>
        <dd>{row.count}</dd>
      </dl>
      <p className="text-muted">{fillText(messages.questionImportNew.visible, { count: row.visible })}</p>
      {row.visible > 0 && (
        <div>
          <Button
            variant="secondary"
            aria-label={`${hide}: ${row.fileName}`}
            onClick={() => {
              change.back()
              setAsked(true)
            }}
          >
            {hide}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={asked}
        title={hide}
        confirmLabel={hide}
        description={messages.examsNew.confirm.hideImport}
        pending={change.pending}
        error={change.error?.text}
        onConfirm={() => {
          confirmed.current = true
          change.submit({ importId: row.id })
        }}
        onClose={() => {
          confirmed.current = false
          setAsked(false)
        }}
      />
    </li>
  )
}
