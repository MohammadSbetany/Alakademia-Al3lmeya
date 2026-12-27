'use client'

import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useLeaveGuard } from '@/components/bulk-save/use-leave-guard'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { MAX_FILE_BYTES } from '@/lib/books/form-rules'
import { messages } from '@/lib/i18n'
import { uploadJob, type Progress } from './upload-job'

const texts = messages.books

export type UploadChoice = { key: string; label: string; help?: string }

type Props = {
  subjectId: string
  /** What admin wants to do with the file. Each has its own button */
  choices: UploadChoice[]
  /** The file is uploaded and checked, and nobody else can see it yet */
  onReady: (uploadId: string, choice: string) => void
}

/** 3.1 and 3.2, before the upload starts. The server checks them again */
function refusal(file: File): string | null {
  if (!/\.pdf\s*$/i.test(file.name)) return texts.notPdf
  if (file.size === 0) return texts.damaged
  return file.size > MAX_FILE_BYTES ? texts.tooLarge : null
}

export function BookUploader({ subjectId, choices, onReady }: Props) {
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const choice = useRef(choices[0]?.key ?? '')
  const job = useRef<ReturnType<typeof uploadJob> | null>(null)
  const busy = progress !== null

  useLeaveGuard(busy, texts.admin.leave)
  useWakeLock(busy)

  useEffect(() => {
    const online = () => job.current?.goOn()
    const offline = () => job.current?.lose()
    // Back from the login in another tab
    const visible = () => document.visibilityState === 'visible' && job.current?.goOn()
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [])
  // The page is left. The server removes what was uploaded after a day
  useEffect(() => () => job.current?.stop(false), [])

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // The same file can be chosen again
    if (!file) return
    const refused = refusal(file)
    setError(refused ?? undefined)
    if (refused) return
    const running = (job.current = uploadJob(subjectId, file, setProgress))
    setProgress({ phase: 'uploading', percent: 0, trouble: null })
    const result = await running.run()
    if (job.current !== running || !result) return
    job.current = null
    setProgress(null)
    if ('error' in result) setError(result.error)
    else onReady(result.uploadId, choice.current)
  }

  function cancel() {
    job.current?.stop(true)
    job.current = null
    setProgress(null)
  }

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        aria-label={texts.admin.chooseFile}
        // Opened by the buttons below, which have the texts
        hidden
        onChange={choose}
      />
      {progress ? (
        <Running progress={progress} onCancel={cancel} onContinue={() => job.current?.goOn()} />
      ) : (
        choices.map(({ key, label, help }) => (
          <div key={key} className="flex flex-col items-start gap-1">
            <Button
              variant={choices.length > 1 ? 'secondary' : 'primary'}
              onClick={() => {
                choice.current = key
                input.current?.click()
              }}
            >
              {label}
            </Button>
            {help && <p className="text-sm text-muted">{help}</p>}
          </div>
        ))
      )}
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  )
}

type RunningProps = { progress: Progress; onCancel: () => void; onContinue: () => void }

function Running({ progress: { phase, percent, trouble }, onCancel, onContinue }: RunningProps) {
  const text = phase === 'uploading' ? texts.uploading : texts.checking
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <p role="status" className="font-bold">
        {text}
      </p>
      <div className="flex items-center gap-3">
        <progress
          value={percent}
          max={100}
          aria-label={text}
          className="h-3 min-w-0 flex-1 appearance-none overflow-hidden rounded-full bg-line [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-primary"
        />
        <bdi dir="ltr" className="tabular-nums">
          {percent}%
        </bdi>
      </div>
      {trouble && (
        <p role="alert" className="rounded-lg border border-field-border bg-tint p-3">
          {trouble === 'offline' && texts.offline}
          {trouble === 'storage' && texts.saveFailed}
          {trouble === 'session' && messages.auth.sessionExpired}
        </p>
      )}
      {trouble === 'session' && (
        <div className="flex flex-wrap items-center gap-3">
          {/* A new tab, so this page keeps the file and what was uploaded */}
          <a
            href="/login"
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
          >
            {texts.admin.openLogin}
          </a>
          <Button variant="secondary" onClick={onContinue}>
            {texts.admin.continueUpload}
          </Button>
        </div>
      )}
      <div>
        <Button variant="secondary" onClick={onCancel}>
          {texts.cancelUpload}
        </Button>
      </div>
    </div>
  )
}

/** Keeps the screen on during the upload, where the browser can. It is released when the page is hidden */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined
    let over = false
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        lock = await navigator.wakeLock.request('screen')
        if (over) void lock.release()
      } catch {
        // For example a low battery. The upload goes on
      }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [active])
}
