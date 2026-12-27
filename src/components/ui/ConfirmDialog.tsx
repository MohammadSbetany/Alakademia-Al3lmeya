'use client'

import { useEffect, useId, useRef, type SyntheticEvent } from 'react'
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
  onConfirm: () => void
  /** Cancel and Escape */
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
  onConfirm,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const textId = useId()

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

  // Escape must not drop a running action
  function handleEscape(event: SyntheticEvent) {
    event.preventDefault()
    if (!pending) onClose()
  }

  // Browsers close the dialog anyway after a repeated Escape
  function handleNativeClose() {
    const dialog = dialogRef.current
    if (!open || !dialog || dialog.open) return
    if (pending) dialog.showModal()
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
        </div>
      )}
    </dialog>
  )
}
