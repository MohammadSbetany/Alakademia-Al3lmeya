'use client'

import { useEffect, useRef, type ReactNode } from 'react'

export function Dialog({ open, label, onClose, children }: { open: boolean; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open) { ref.current?.showModal(); return () => ref.current?.close() } }, [open])
  return <dialog ref={ref} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose() }} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-5 text-ink backdrop:bg-ink/60">
    {open && <div className="flex flex-col gap-4">{children}</div>}
  </dialog>
}
