import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import type { Ended } from './attempt-client'

const t = messages.examTaking, n = messages.examTakingNew

/** 7.7, or the same for choices that were made after a submission without an answer */
export function LostText({ by, lost }: { by: Ended['by']; lost: number }) {
  if (lost === 0 || (by !== 'TIME' && by !== 'SUBMITTED')) return null
  return <p className="font-bold">{fillText(by === 'TIME' ? t.lost : n.lostAfterSubmit, { count: lost })}</p>
}

/** 7.9: the first moment at which the results can be visible to this student, or null when it has passed */
export type ResultFrom = string | null

function ResultText({ from }: { from: ResultFrom }) {
  if (from === null) return <p>{t.resultLater}</p>
  const moment = new Date(from)
  return <p>{fillText(t.resultFrom, { date: formatDate(moment), time: formatTime(moment) })}</p>
}

type Props = {
  by: Ended['by']
  at: string
  lost: number
  /** Undefined while the server has not said yet how the attempt ended */
  resultFrom: ResultFrom | undefined
}

/** 7.3, 7.6, 7.9, 9.5: how an attempt ended. No question, answer or points (7.8) */
export function EndText({ by, at, lost, resultFrom }: Props) {
  return (
    <>
      <p className="text-lg font-bold">{by === 'WITHDRAWN' ? t.withdrawn : by === 'SUBMITTED' ? t.submitted : t.timeOver}</p>
      {by === 'SUBMITTED' && <p>{fillText(n.submittedAt, { time: formatTime(new Date(at)) })}</p>}
      {resultFrom !== undefined && by !== 'WITHDRAWN' && <ResultText from={resultFrom} />}
      <LostText by={by} lost={lost} />
    </>
  )
}
