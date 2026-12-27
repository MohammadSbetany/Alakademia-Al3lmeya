'use client'

import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'
import { fillText } from '@/lib/i18n/warnings'
import { Dialog } from './Dialog'
import type { Pager } from './QuestionPager'

const t = messages.examTaking

/** 7.1, 7.2 and the text of 7.4. The caller submits, and closes it */
export function SubmitDialog({ open, pager, sending, failed, onSubmit, onClose }: {
  open: boolean; pager: Pick<Pager, 'missing' | 'go'>; sending: boolean; failed: boolean; onSubmit: () => void; onClose: () => void
}) {
  const { missing, go } = pager
  return (
    <Dialog open={open} label={t.confirmSubmit} onClose={() => { if (!sending) onClose() }}>
      <p className="font-bold">{t.confirmSubmit}</p>
      {missing.length > 0 && <><p>{fillText(t.missing, { count: missing.length })}</p>
        <button type="button" disabled={sending} className="min-h-11 self-start text-primary underline" onClick={() => { flushSync(onClose); go(missing[0].id) }}>{messages.examTakingNew.firstMissing}</button></>}
      {failed && <p role="alert" className="font-bold text-danger">{t.submitFailed}</p>}
      <Button pending={sending} onClick={onSubmit}>{t.submit}</Button>
      <Button variant="secondary" disabled={sending} onClick={onClose}>{t.back}</Button>
    </Dialog>
  )
}
