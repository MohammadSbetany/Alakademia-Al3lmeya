'use client'

import { useEffect, useState } from 'react'
import { openShareWindow, saveFile } from '@/components/share/share'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { messages } from '@/lib/i18n'
import { AnswersPages } from './AnswersPages'

const texts = messages.readyResults
type Loaded = { file: File; bytes: Uint8Array }

/** Requirement 4.11 to 4.15. Loads the file once, and again only when `mark` changes: the content is another one then */
export function AnswersFile({ examId, mark, name }: { examId: string; mark: string; name: string }) {
  const [attempt, setAttempt] = useState(0)
  // A new one for another content, so an old file can never be shared while the new one loads
  return <Loader key={`${mark} ${attempt}`} examId={examId} name={name} retry={() => setAttempt(attempt + 1)} />
}

function Loader({ examId, name, retry }: { examId: string; name: string; retry: () => void }) {
  const [state, setState] = useState<Loaded | { error: string } | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    const stop = new AbortController()
    async function load(): Promise<Loaded | { error: string }> {
      const response = await fetch(`/api/ready-results/${examId}/answers`, { cache: 'no-store', signal: stop.signal })
      if (response.redirected) { location.replace(response.url); return { error: '' } }
      // Every refusal is one Arabic sentence
      if (!response.ok) return { error: response.headers.get('content-type')?.startsWith('text/plain') ? await response.text() : texts.answersFailed }
      const buffer = await response.arrayBuffer()
      return { file: new File([buffer], name, { type: 'application/pdf' }), bytes: new Uint8Array(buffer) }
    }
    load().catch(() => ({ error: texts.answersFailed })).then((next) => { if (!stop.signal.aborted) setState(next) })
    return () => stop.abort()
  }, [examId, name])

  if (!state) return <p role="status">{texts.answersLoading}</p>
  if ('error' in state) return (
    <div className="flex flex-col items-start gap-3">
      <ErrorMessage id={`answers-${examId}`}>{state.error}</ErrorMessage>
      <Button variant="secondary" onClick={retry}>{texts.retry}</Button>
    </div>
  )
  async function share({ file }: Loaded) {
    setNote('')
    if ((await openShareWindow({ files: [file] })) !== 'impossible') return
    saveFile(file)
    setNote(texts.downloaded)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => share(state)}>{texts.share}</Button>
        <Button variant="secondary" onClick={() => saveFile(state.file)}>{texts.download}</Button>
      </div>
      <p role="status" className="empty:hidden">{note}</p>
      <AnswersPages bytes={state.bytes} />
    </div>
  )
}
