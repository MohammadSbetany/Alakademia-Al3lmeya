'use client'

import { useEffect, useRef } from 'react'
import { tryAgainAction } from '@/app/actions/grades'
import { useChange } from '@/components/academics/use-change'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { TextLink } from '@/components/ui/TextLink'
import type { Stopped } from '@/lib/grades/automatic'
import { fillText, messages } from '@/lib/i18n'
import { StoppedReason } from './StoppedReason'

const texts = messages.grades

/** The answer of one try. `stopped` null: nothing more to do */
export type Tried = { name: string; stopped: Stopped | null }

type Props = { studentId: string; name: string; onTried: (tried: Tried | null) => void }

/** 10.12: the year result and the move of one student again */
export function TryAgain({ studentId, name, onTried }: Props) {
  const change = useChange<{ studentId: string }, Stopped | null>(tryAgainAction, (stopped) => onTried({ name, stopped }))
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="secondary"
        pending={change.pending}
        aria-label={fillText(texts.actionFor, { action: texts.tryAgain, part: name })}
        onClick={() => {
          onTried(null)
          change.submit({ studentId })
        }}
      >
        {texts.tryAgain}
      </Button>
      <ErrorMessage>{change.error?.text}</ErrorMessage>
    </div>
  )
}

/** Above the list, because a student who was moved is not on it any more */
export function TriedMessage({ tried, waitingLink = false }: { tried: Tried | null; waitingLink?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  // The button can be far down the list, and the reason must be seen
  useEffect(() => {
    if (tried) box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [tried])
  return (
    <div ref={box} role="status" className="scroll-my-24 empty:hidden">
      {tried && (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <p className="font-bold break-words">{fillText(tried.stopped ? texts.stillWaits : texts.triedAgain, { name: tried.name })}</p>
          {tried.stopped && <StoppedReason stopped={tried.stopped} />}
          {tried.stopped && waitingLink && (
            <div className="-ms-3">
              <TextLink href="/admin/waiting">{messages.academics.page.waiting}</TextLink>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
