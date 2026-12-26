'use client'

import { useEffect, useId, useRef, type ReactNode, type SyntheticEvent } from 'react'
import { messages } from '@/lib/i18n'
import { Button } from './Button'
import { ErrorMessage } from './ErrorMessage'

type Props = {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  danger?: boolean
  /** True while the confirmed action runs */
  pending: boolean
  error?: string
  /** Replaces the question after the action, for example a code that is shown once */
  result?: ReactNode
  onConfirm: () => void
  /** Cancel, Escape, and the close button of a result */
  onClose: () => void
}

/** Only asks and shows. The caller does the work and decides when to close. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = messages.ui.confirm,
  danger = false,
  pending,
  error,
  result,
  onConfirm,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const textId = useId()
  const hasResult = Boolean(result)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    const opener = document.activeElement as HTMLElement | null
    dialog.showModal()
    // The safe choice, so a quick Enter changes nothing
    cancelRef.current?.focus()
    return () => {
      dialog.close()
      opener?.focus()
    }
  }, [open])

  // The confirm button is gone, so move to what replaced it
  useEffect(() => {
    if (open && hasResult) resultRef.current?.focus()
  }, [open, hasResult])

  // Escape must not drop a running action, or lose a result that is shown once
  const locked = pending || hasResult

  function handleEscape(event: SyntheticEvent) {
    event.preventDefault()
    if (!locked) onClose()
  }

  // Browsers close the dialog anyway after a repeated Escape
  function handleNativeClose() {
    const dialog = dialogRef.current
    if (!open || !dialog || dialog.open) return
    if (locked) dialog.showModal()
    else onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={handleEscape}
      onClose={handleNativeClose}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-5 text-ink backdrop:bg-ink/60"
    >
      {open && (
        <div className="flex flex-col gap-4">
          <h2 id={titleId} className="text-xl font-bold">
            {title}
          </h2>
          {hasResult ? (
            <>
              <div id={textId} ref={resultRef} tabIndex={-1} className="rounded-lg bg-tint p-4">
                {result}
              </div>
              <Button onClick={onClose}>{messages.ui.close}</Button>
            </>
          ) : (
            <>
              <p id={textId}>{description}</p>
              <ErrorMessage>{error}</ErrorMessage>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button variant={danger ? 'danger' : 'primary'} pending={pending} onClick={onConfirm}>
                  {confirmLabel}
                </Button>
                <Button ref={cancelRef} variant="secondary" disabled={pending} onClick={onClose}>
                  {messages.ui.cancel}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </dialog>
  )
}
