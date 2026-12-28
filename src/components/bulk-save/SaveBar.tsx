'use client'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { pressButton } from '@/components/ui/press-button'

type Props = { totals: string; label: string; pending: boolean; onSave: () => void; children?: ReactNode }

/** Always on the screen, above the links of a phone. The messages are here too, because the user is somewhere in a long list */
export function SaveBar({ totals, label, pending, onSave, children }: Props) {
  return (
    // As wide as the page: the negative margin is the padding of <main>
    <div data-save-bar className="sticky bottom-(--bottom-nav-height) z-10 -mx-4 border-t border-line bg-surface px-4 py-2">
      <div role="status" className="max-h-40 overflow-y-auto">{children}</div>
      <div className="flex flex-wrap items-center gap-x-3">
        <p className="min-w-24 flex-1 text-sm">{totals}</p>
        <Button pending={pending} {...pressButton(onSave)} className="shrink-0">{label}</Button>
      </div>
    </div>
  )
}
