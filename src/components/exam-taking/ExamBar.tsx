'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { fillText, messages } from '@/lib/i18n'
import type { View } from './attempt-client'

const t = messages.examTaking, n = messages.examTakingNew

export const offlineText = (waiting: number) => (waiting > 0 ? fillText(t.offline, { count: waiting }) : n.offlineAllSaved)

/** 4.3: always on the screen, except in a window that is too low for it (15.6). globals.css keeps the focus below it */
export function ExamBar({ view, children }: { view: View; children: ReactNode }) {
  const { left, spoken } = useTime(view.deadline)
  return (
    <section aria-label={n.timeLeft} data-exam-bar className="top-0 z-10 -mx-4 border-b border-line bg-page px-4 py-2 [@media(min-height:30rem)]:sticky">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p role="timer" aria-live="off">
          <span className="block text-sm leading-tight text-muted">{n.timeLeft}</span>
          {/* A screen reader says "25:05" like a time of the day, and a text that changes every second again and again */}
          <bdi aria-hidden="true" dir="ltr" className="text-xl font-bold tabular-nums">{left === null ? '' : clock(left)}</bdi>
          <span className="sr-only">{left === null ? '' : inWords(left)}</span>
        </p>
        {children}
      </div>
      <div className="flex flex-wrap justify-between gap-x-3">
        <SaveState view={view} />
        {/* 15.4. Beside the save state, so the question does not move under the finger */}
        <p role="status" className="text-sm font-bold">{spoken}</p>
      </div>
    </section>
  )
}

/** 5.3. Screen readers hear only a lost connection and its return, not every save (15.3) */
function SaveState({ view: { offline, waiting } }: { view: View }) {
  const text = offline ? offlineText(waiting) : waiting > 0 ? t.saving : t.saved
  const [spoken, setSpoken] = useState('')
  const wasOffline = useRef(false)
  useEffect(() => {
    if (offline === wasOffline.current || (!offline && waiting > 0)) return
    wasOffline.current = offline
    setSpoken(text)
  }, [offline, waiting, text])

  return (
    <>
      <p data-save-state className={`text-sm ${offline ? 'font-bold' : 'text-muted'}`}>
        {!offline && waiting === 0 && <span aria-hidden="true">✓ </span>}
        {text}
      </p>
      <p role="status" className="sr-only">{spoken}</p>
    </>
  )
}

const SPOKEN = [[600, t.left.ten], [300, t.left.five], [60, t.left.one]] as const
/** The seconds in which such a text is still true enough, for a phone that slept */
const LATE = 20
const SHOWN_FOR = 30_000

/** The remaining seconds, and the text of 15.4 for a while */
function useTime(deadline: number) {
  const [left, setLeft] = useState<number | null>(null)
  const [spoken, setSpoken] = useState('')
  const last = useRef(0)

  useEffect(() => {
    // Not the clock of the device, which can be wrong (3.3)
    const tick = () => {
      const now = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
      const passed = SPOKEN.find(([seconds]) => last.current > seconds && now <= seconds && now > seconds - LATE)
      if (passed) setSpoken(passed[1])
      last.current = now
      setLeft(now)
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [deadline])

  useEffect(() => {
    if (spoken === '') return
    const timer = setTimeout(() => setSpoken(''), SHOWN_FOR)
    return () => clearTimeout(timer)
  }, [spoken])

  return { left, spoken }
}

const inWords = (seconds: number) =>
  seconds < 60 ? n.lastMinute : fillText(n.minutesLeft, { count: Math.floor(seconds / 60) })

/** 9:05 or 1:09:05 */
export function clock(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  const rest = `${two(minutes % 60)}:${two(seconds % 60)}`
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${rest}` : rest
}
