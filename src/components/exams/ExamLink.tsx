'use client'

import { useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/Button'
import { BUTTON, VARIANTS } from '@/components/ui/button-style'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'

const texts = messages.examLink
const never = () => () => {}

type Props = {
  examId: string
  /** The name, or the type for a midterm and a final */
  name: string
  subject: string
  endsAt: string
}

/** 17.2: the link of a running exam, for the groups of the classes. The address has only the ID of the exam (17.1) */
export function ExamLink({ examId, name, subject, endsAt }: Props) {
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null)
  // Only the browser knows the address under which this site is open
  const site = useSyncExternalStore(never, () => location.origin, () => null)
  if (!site) return null

  const end = new Date(endsAt)
  const message = [
    fillText(texts.name, { exam: name, subject }),
    fillText(texts.ends, { date: formatDate(end), time: formatTime(end) }),
    `${site}/exams/${examId}`,
  ].join('\n')

  async function copy() {
    setResult(null)
    try {
      await navigator.clipboard.writeText(message)
      setResult('copied')
    } catch {
      setResult('copyFailed')
    }
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row">
        {/* A link, so that no popup blocker stops it. WhatsApp does not learn from which page it came */}
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank" rel="noopener noreferrer"
          className={`${BUTTON} ${VARIANTS.primary}`}
        >
          {texts.share}
        </a>
        <Button variant="secondary" onClick={copy}>{texts.copy}</Button>
      </div>
      <p role="status" className="font-bold not-empty:mt-3">{result && texts[result]}</p>
      {result === 'copyFailed' && (
        <p className="mt-3 rounded-lg border border-field-border bg-surface p-3 whitespace-pre-wrap wrap-anywhere select-all">{message}</p>
      )}
    </div>
  )
}
