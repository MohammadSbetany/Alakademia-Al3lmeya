'use client'

import { useState } from 'react'
import { closeLecturesAction, restoreLectureAction } from '@/app/actions/lectures'
import { useChange } from '@/components/academics/use-change'
import { mayLose } from '@/components/bulk-save/use-leave-guard'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { messages } from '@/lib/i18n'
import type { ShownLecture } from '@/lib/lectures'

const texts = messages.lectures
const confirm = texts.new.confirm
type Asked = 'CANCELLED' | 'MISTAKE' | 'RESTORE'
const DIALOGS = {
  CANCELLED: { ...confirm.cancel, label: texts.action.cancel },
  MISTAKE: { ...confirm.mistake, label: texts.action.mistake },
  // "Undo" beside "back" would say nothing: in Arabic they are nearly one word
  RESTORE: { ...confirm.restore, label: confirm.restore.title },
}

/** Change, cancel, mark and restore one lecture. Each one asks first (4.4 to 4.8) */
export function LectureActions({ lecture }: { lecture: ShownLecture }) {
  const [asked, setAsked] = useState<Asked | null>(null)
  const close = () => setAsked(null)
  const done = () => {
    close()
    announceSaved()
  }
  const closing = useChange<{ status: 'CANCELLED' | 'MISTAKE' }, null>(
    ({ status, confirmed }) => closeLecturesAction({ lectures: [lecture], status, confirmed }),
    done
  )
  const restoring = useChange<object, null>(({ confirmed }) => restoreLectureAction({ lecture, confirmed }), done)
  const change = asked === 'RESTORE' ? restoring : closing
  const { status } = lecture

  function ask(next: Asked) {
    // A cancelled lecture and a mistake have no attendance form, so unsaved choices below would be gone
    if (!mayLose(texts.new.dropChoices)) return
    closing.back()
    restoring.back()
    setAsked(next)
  }

  return (
    <div className="flex flex-wrap gap-2">
      {status === 'SCHEDULED' && (
        <>
          <ButtonLink href={`/admin/lectures/${lecture.id}/edit`} variant="secondary">
            {texts.new.edit}
          </ButtonLink>
          <Button variant="secondary" onClick={() => ask('CANCELLED')}>
            {texts.action.cancel}
          </Button>
        </>
      )}
      {status !== 'SCHEDULED' && (
        <Button variant="secondary" onClick={() => ask('RESTORE')}>
          {messages.academics.action.undo}
        </Button>
      )}
      {status !== 'MISTAKE' && (
        <Button variant="secondary" onClick={() => ask('MISTAKE')}>
          {texts.action.mistake}
        </Button>
      )}
      {asked && (
        <ConfirmDialog
          // First the question, and then the warnings, if there are any
          open={change.groups.length === 0}
          title={DIALOGS[asked].title}
          description={DIALOGS[asked].text}
          confirmLabel={DIALOGS[asked].label}
          danger={asked !== 'RESTORE'}
          pending={change.pending}
          error={change.error?.text}
          onConfirm={() => (asked === 'RESTORE' ? restoring.submit({}) : closing.submit({ status: asked }))}
          onClose={close}
        />
      )}
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={() => {
          change.back()
          close()
        }}
      />
    </div>
  )
}
