'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import type { Outcome } from '@/lib/academics/change'
import { getMessage, messages } from '@/lib/i18n'
import { MAX_FILE_BYTES } from '@/lib/question-import/limits'

const { connectionLost } = messages.questionBank
const { tooLarge, action } = messages.questionImport

/** The preview, or the text of the error. Null: the page is leaving for the login */
async function send(subjectId: string, file: File): Promise<{ previewId: string } | { error: string } | null> {
  try {
    const response = await fetch(`/api/subjects/${subjectId}/question-imports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name.toWellFormed()) },
      body: file,
      // Only requireAuth() redirects here, and fetch() would follow it to the HTML of the login page
      redirect: 'manual',
    })
    if (response.type === 'opaqueredirect') {
      location.assign('/login?expired=1')
      return null
    }
    const answer = (await response.json()) as Outcome<{ previewId: string }>
    if (answer.success) return answer.data
    return { error: 'error' in answer ? getMessage(answer.error) : connectionLost }
  } catch {
    return { error: connectionLost } // Offline, an error of the server, or the answer broke off
  }
}

export function ImportUpload({ subjectId }: { subjectId: string }) {
  const router = useRouter()
  /** Kept after an error, so a second try needs no new choice */
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string>()
  const [reading, setReading] = useState(false)
  /** A second tap comes before the page shows that the first one runs */
  const busy = useRef(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !file) return
    if (file.size > MAX_FILE_BYTES) return setError(tooLarge)
    busy.current = true
    setError(undefined)
    setReading(true)
    const answer = await send(subjectId, file)
    // The page stays busy while the preview opens
    if (answer && 'previewId' in answer) return router.push(`/admin/question-bank/${subjectId}/import/${answer.previewId}`)
    busy.current = false
    setReading(false)
    setError(answer?.error)
  }

  return (
    <form onSubmit={submit} className="flex flex-col items-start gap-4 rounded-xl border border-line bg-surface p-4">
      <label className="flex w-full min-w-0 flex-col gap-1 font-bold">
        {messages.examsNew.chooseFile}
        <input
          type="file"
          accept=".docx"
          aria-describedby="import-error"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null)
            setError(undefined)
          }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-field-border bg-surface p-2 text-base font-normal"
        />
      </label>
      <ErrorMessage id="import-error">{error}</ErrorMessage>
      <Button type="submit" pending={reading} disabled={!file}>
        {action.open}
      </Button>
      <p role="status" className="font-bold">
        {reading ? messages.examsNew.reading : ''}
      </p>
    </form>
  )
}
