'use client'

import { useId, useLayoutEffect, useRef, type ReactNode, type SyntheticEvent } from 'react'
import { messages } from '@/lib/i18n'
import { Button } from './Button'
import { ErrorMessage } from './ErrorMessage'
import { focusNearby } from './use-focus-back'

type Props = {
  open: boolean
  title: string
  /** A long one scrolls, and the buttons stay visible */
  description: ReactNode
  /** Between the description and the error */
  children?: ReactNode
  /** What happens, best the words of the button that opened it. Never only "confirm" */
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  /** True while the confirmed action runs */
  pending: boolean
  error?: string
  /** Without it there is only the cancel button */
  onConfirm?: () => void
  /** Cancel and Escape */
  onClose: () => void
}

/** Only asks and shows. The caller does the work and decides when to close. */
export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = messages.ui.cancel,
  danger = false,
  pending,
  error,
  onConfirm,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const textId = useId()

  // Before the browser paints, so no frame shows the text in a dialog that is still closed. React runs every cleanup first:
  // a dialog that replaces another one opens after the old one closed, and both return to the same opener
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    const opener = document.activeElement as HTMLElement | null
    const path = location.pathname
    dialog.showModal()
    // A long text scrolls with the arrow keys. Safari does not stop at it without help
    const text = textRef.current!
    if (text.scrollHeight > text.clientHeight) text.tabIndex = 0
    // The safe choice, so a quick Enter changes nothing. With large text the dialog still shows its title first
    cancelRef.current?.focus({ preventScroll: true })
    dialog.scrollTop = 0
    // Safari scrolls to the button after this, so with large text only the buttons would show
    const frame = requestAnimationFrame(() => { dialog.scrollTop = 0 })
    return () => {
      cancelAnimationFrame(frame)
      dialog.close()
      opener?.focus()
      // The new page can come before the dialog closes, without the button that opened it, or in the same step.
      // It does nothing while the button has the focus
      if (opener !== document.body) focusNearby(dialog, path)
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
      {/* No height limit: with large text the dialog itself scrolls, and no part of it shrinks to nothing */}
      {open && (
        <div className="flex flex-col gap-4">
          <h2 id={titleId} className="text-xl font-bold">
            {title}
          </h2>
          <div ref={textRef} id={textId} className="max-h-[max(10rem,calc(100dvh-22rem))] overflow-y-auto scroll-shadows">
            {description}
          </div>
          {children}
          <ErrorMessage>{error}</ErrorMessage>
          <div className="flex flex-col gap-3 sm:flex-row">
            {onConfirm && (
              <Button variant={danger ? 'danger' : 'primary'} pending={pending} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            )}
            <Button ref={cancelRef} variant="secondary" disabled={pending} onClick={onClose}>
              {cancelLabel}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  )
}
