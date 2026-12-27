import { fillText, formatTime, messages } from '@/lib/i18n'
import type { Ended } from './attempt-client'

const t = messages.examTaking, n = messages.examTakingNew

/** 7.7, or the same for choices that were made after a submission without an answer */
export function LostText({ by, lost }: { by: Ended['by']; lost: number }) {
  if (lost === 0 || (by !== 'TIME' && by !== 'SUBMITTED')) return null
  return <p className="font-bold">{fillText(by === 'TIME' ? t.lost : n.lostAfterSubmit, { count: lost })}</p>
}

/** 7.3, 7.6, 9.5: how an attempt ended. No question, answer or points (7.8) */
export function EndText({ by, at, lost }: { by: Ended['by']; at: string; lost: number }) {
  return (
    <>
      <p className="text-lg font-bold">{by === 'WITHDRAWN' ? t.withdrawn : by === 'SUBMITTED' ? t.submitted : t.timeOver}</p>
      {by === 'SUBMITTED' && (
        <>
          <p>{fillText(n.submittedAt, { time: formatTime(new Date(at)) })}</p>
          <p>{t.resultLater}</p>
        </>
      )}
      <LostText by={by} lost={lost} />
    </>
  )
}
