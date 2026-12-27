'use client'

import { flushSync } from 'react-dom'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { fillText, messages } from '@/lib/i18n'
import type { Pager } from './QuestionPager'

const t = messages.examTaking

type Props = {
  open: boolean
  pager: Pick<Pager, 'missing' | 'go'>
  sending: boolean
  failed: boolean
  onSubmit: () => void
  onClose: () => void
}

/** 7.1, 7.2 and the text of 7.4. The caller submits, and closes it */
export function SubmitDialog({ open, pager: { missing, go }, sending, failed, onSubmit, onClose }: Props) {
  function openFirst() {
    flushSync(onClose) // It gives the focus back first
    go(missing[0].id)
  }

  return (
    <ConfirmDialog
      open={open} title={t.submit} description={t.confirmSubmit} confirmLabel={t.submit}
      pending={sending} error={failed && !sending ? t.submitFailed : undefined} onConfirm={onSubmit} onClose={onClose}
    >
      {missing.length > 0 && (
        <div>
          <p className="font-bold">{fillText(t.missing, { count: missing.length })}</p>
          {!sending && (
            <button
              type="button" onClick={openFirst}
              className="min-h-11 cursor-pointer text-start font-bold text-primary underline underline-offset-4 hover:text-primary-strong"
            >
              {messages.examTakingNew.firstMissing}
            </button>
          )}
        </div>
      )}
    </ConfirmDialog>
  )
}
