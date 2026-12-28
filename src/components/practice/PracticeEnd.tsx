'use client'

import { useEffect, useRef } from 'react'
import { TextLink } from '@/components/ui/TextLink'
import { messages } from '@/lib/i18n'

export type End = { text: string; result?: boolean }

/** It takes the focus, because the question with the focus is gone */
export function PracticeEnd({ id, text, result }: End & { id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
      <p className="text-lg font-bold">{text}</p>
      <div className="-mx-3 flex flex-col">
        {result && <TextLink href={`/student/practice/${id}/result`}>{messages.practiceNew.showResult}</TextLink>}
        <TextLink href="/student/practice">{messages.practiceNew.toPractice}</TextLink>
      </div>
    </div>
  )
}
