'use client'

import { useState, useTransition } from 'react'
import { deactivateAccount, reactivateAccount } from '@/app/actions/account-management'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { getMessage, messages } from '@/lib/i18n'
import { send } from './send'

const texts = messages.accounts

export type Change = 'deactivate' | 'reactivate'
type Props = {
  id: string
  name: string
  /** Not read from the account: the refreshed list would turn the open dialog into the opposite question */
  change: Change
  onSaved: (message: string) => void
  onClose: () => void
}

/** Asks about one change of an account, and sends it. Nothing is sent before admin confirms it */
export function AccountChange({ id, name, change, onSaved, onClose }: Props) {
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()

  function confirm() {
    startTransition(async () => {
      const save = change === 'deactivate' ? deactivateAccount : reactivateAccount
      const result = await send(() => save(id))
      if (!result.success) {
        setError(getMessage(result.error))
        return
      }
      onClose()
      onSaved(`${texts[change].done} ${name}`)
    })
  }

  return (
    <ConfirmDialog
      open
      title={`${texts[change].title} ${name}`}
      description={texts[change].text}
      confirmLabel={texts[change].open}
      danger={change === 'deactivate'}
      pending={pending}
      error={error}
      onConfirm={confirm}
      onClose={onClose}
    />
  )
}
