'use client'

import { useEffect, useState } from 'react'
import { lostChoices, type Ended } from './attempt-client'
import { EndText, LostText, type ResultFrom } from './EndText'

type Props = {
  /** The last attempt, which has ended */
  attemptId: string
  by: Ended['by']
  at: string
  resultFrom: ResultFrom
  /** Only the number of lost choices, for an exam with visible results or a new makeup exam */
  onlyLost?: boolean
}

/** On the exam page. 7.7: also when the student comes back only later to the device that still has choices */
export function EndedHere({ attemptId, by, at, resultFrom, onlyLost = false }: Props) {
  const [lost, setLost] = useState(0)
  useEffect(() => {
    let shown = true
    void lostChoices(attemptId).then((count) => {
      if (shown && count) setLost(count)
    })
    return () => { shown = false }
  }, [attemptId])

  if (onlyLost && lost === 0) return null
  return (
    <div role="status" className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-5">
      {onlyLost ? <LostText by={by} lost={lost} /> : <EndText by={by} at={at} lost={lost} resultFrom={resultFrom} />}
    </div>
  )
}
