'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { AFTER_LOGOUT_MS, SESSION_CHANNEL } from '@/components/books/session'

/** Runs after a logout in another tab. Twice, because a slow logout can end after the first time */
export function useAfterLogout(run: () => void): void {
  const latest = useRef(run)
  useEffect(() => { latest.current = run })

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(SESSION_CHANNEL)
    let timers: ReturnType<typeof setTimeout>[] = []
    channel.onmessage = () => {
      timers.forEach(clearTimeout)
      timers = [AFTER_LOGOUT_MS, 5 * AFTER_LOGOUT_MS].map((wait) => setTimeout(() => latest.current(), wait))
    }
    return () => {
      timers.forEach(clearTimeout)
      channel.close()
    }
  }, [])
}

/** Pages that can show questions, answers or results. Other pages stay, because they can hold unsaved work */
const WITH_QUESTIONS = /\/(question-bank|question-reports|exams|makeup-requests|practice)(\/|$)/

/** question-bank-exams 12.8: the page asks the server again, and that leads to the login */
export function SessionWatch() {
  const router = useRouter()
  const path = usePathname() ?? ''
  useAfterLogout(() => { if (WITH_QUESTIONS.test(path)) router.refresh() })
  return null
}
