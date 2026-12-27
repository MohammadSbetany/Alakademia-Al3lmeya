'use client'

import { useEffect, useRef, useState } from 'react'
import { replacePage } from '@/components/books/navigate'
import { openShareWindow, saveFile } from '@/components/share/share'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { messages } from '@/lib/i18n'
import { AnswersPages } from './AnswersPages'

const texts = messages.readyResults
/** The answers of the server that say more than "try again" (4.7, 6.5) */
const WITH_REASON = [404, 409, 422]

type Props = {
  examId: string
  /** The name of the file */
  name: string
}
type Loaded = { file: File; bytes: Uint8Array }
type State = Loaded | { error: string }

/** 4.11 to 4.15. `mark` is another one when the content is another one (5.3) */
export function AnswersFile({ mark, ...props }: Props & { mark: string }) {
  const [attempt, setAttempt] = useState(0)
  const place = useRef<HTMLDivElement>(null)

  function retry() {
    place.current?.focus() // The button with the focus goes away
    setAttempt(attempt + 1)
  }

  return (
    <div ref={place} tabIndex={-1} className="outline-none">
      {/* A new one for another content, so an old file can never be shared while the new one is loaded */}
      <Loader key={`${mark} ${attempt}`} {...props} retry={retry} />
    </div>
  )
}

/** Null: the session has ended, and the browser is on its way to the login */
async function load(examId: string, name: string, signal: AbortSignal): Promise<State | null> {
  const response = await fetch(`/api/ready-results/${examId}/answers`, { cache: 'no-store', signal })
  if (response.redirected) {
    replacePage(response.url)
    return null
  }
  if (!response.ok) return { error: WITH_REASON.includes(response.status) ? await response.text() : texts.answersFailed }
  const buffer = await response.arrayBuffer()
  return { file: new File([buffer], name, { type: 'application/pdf' }), bytes: new Uint8Array(buffer) }
}

function Loader({ examId, name, retry }: Props & { retry: () => void }) {
  const [state, setState] = useState<State | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    // The server also stops making a file that nobody waits for
    const stop = new AbortController()
    void load(examId, name, stop.signal)
      .catch(() => ({ error: texts.answersFailed }))
      .then((next) => { if (!stop.signal.aborted) setState(next) })
    return () => stop.abort()
  }, [examId, name])

  if (!state) return <p role="status">{texts.answersLoading}</p>
  if ('error' in state) return <Failed text={state.error} retry={retry} />

  const { file, bytes } = state
  async function share() {
    setNote('')
    // Nothing before this line may wait: a phone opens the window only directly in the tap (4.13)
    if ((await openShareWindow({ files: [file] })) !== 'impossible') return
    saveFile(file)
    setNote(texts.downloaded)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button onClick={share}>{texts.share}</Button>
        <Button variant="secondary" onClick={() => saveFile(file)}>{texts.download}</Button>
      </div>
      <div role="status" className="font-bold empty:-mb-3">{note}</div>
      {/* Without the preview, the file and its buttons still work */}
      <AnswersPages bytes={bytes} failed={<Failed text={texts.answersFailed} retry={retry} />} />
    </div>
  )
}

function Failed({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <ErrorMessage>{text}</ErrorMessage>
      <Button variant="secondary" onClick={retry}>{texts.retry}</Button>
    </div>
  )
}
