'use client'

import { usePathname } from 'next/navigation'
import { useAfterLogout } from '@/components/books/session'

/** Pages that can show questions, answers or results. Other pages stay, because they can hold unsaved work */
const WITH_QUESTIONS = /\/(question-bank|question-reports|exams|makeup-requests|practice|ready-results|student\/grades)(\/|$)/

/** question-bank-exams 12.8. A page that the server still gives stays as it is, for example after a logout that failed */
async function leave() {
  try {
    const response = await fetch(location.href, { method: 'HEAD', redirect: 'manual', cache: 'no-store' })
    if (response.type === 'opaqueredirect') location.reload() // To the login
  } catch {
    // No connection: the logout has not reached the server either
  }
}

export function SessionWatch() {
  const path = usePathname() ?? ''
  useAfterLogout(() => { if (WITH_QUESTIONS.test(path)) void leave() })
  return null
}
