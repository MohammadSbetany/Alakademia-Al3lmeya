'use client'

import { useEffect, useState } from 'react'
import { lostChoices } from './attempt-client'
import { Ended } from './ExamScreen'

/** 7.7: also when the student opens the exam only later on the device that still has choices */
export function EndedHere({ attemptId, by, at }: { attemptId: string; by: string; at: string }) {
  const [lost, setLost] = useState(0)
  useEffect(() => { void lostChoices(attemptId).then(setLost) }, [attemptId])
  return <Ended by={by} at={at} lost={lost} />
}
