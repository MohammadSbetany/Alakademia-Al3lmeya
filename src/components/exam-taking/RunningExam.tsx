'use client'

import { useEffect, useState } from 'react'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { useSafeRefresh } from '@/components/ui/use-safe-refresh'
import { messages } from '@/lib/i18n'
import { clock } from './ExamBar'
import { useFreshPage } from './use-fresh-page'

const t = messages.examTaking

/** 1.6. `left`: seconds from `now`, the time of the server. The clock of the device can be wrong */
export function RunningExam({ title, href, left, now }: { title: string; href: string; left: number; now: string }) {
  const [refresh] = useSafeRefresh()
  // With the exam: a second one on the same page is not a page that comes back, and would load it again without end
  useFreshPage(`${now} ${href}`)
  const [passed, setPassed] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setPassed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => {
      clearInterval(timer)
      setPassed(0)
    }
  }, [left, now])

  const over = passed >= left
  useEffect(() => {
    if (over) refresh()
  }, [over, refresh])

  return (
    <section aria-label={`${t.runningNow}: ${title}`} className="flex flex-col gap-3 rounded-xl border-2 border-primary bg-surface p-4">
      <div>
        <h2 className="text-lg font-bold">{t.runningNow}</h2>
        <p className="wrap-anywhere">{title}</p>
        <p role="timer" aria-live="off">
          {messages.examTakingNew.timeLeft}: <bdi dir="ltr" className="font-bold tabular-nums">{clock(Math.max(0, left - passed))}</bdi>
        </p>
      </div>
      <ButtonLink href={href} label={`${t.resume}: ${title}`}>{t.resume}</ButtonLink>
    </section>
  )
}
