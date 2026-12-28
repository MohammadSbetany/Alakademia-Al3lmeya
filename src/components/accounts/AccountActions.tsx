'use client'

import { useState, useTransition } from 'react'
import { deactivateAccount, reactivateAccount } from '@/app/actions/account-management'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { Account } from '@/lib/accounts'
import { getMessage, messages } from '@/lib/i18n'
import { send } from './send'

const texts = messages.accounts

type Change = 'deactivate' | 'reactivate'
type Props = {
  account: Account
  /** Tells this account from the others of the list */
  name: string
  /** The account of the admin who looks at the list. Nobody can deactivate their own account. */
  isOwn: boolean
  onSaved: (message: string) => void
}

/** The buttons of one account. Nothing is sent before admin confirms it in the dialog. */
export function AccountActions({ account, name, isOwn, onSaved }: Props) {
  // Not read from the account: the refreshed list would turn the open dialog into the opposite question
  const [change, setChange] = useState<Change | null>(null)
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()
  const possible: Change = account.active ? 'deactivate' : 'reactivate'

  function open() {
    setError(undefined)
    setChange(possible)
  }

  function confirm() {
    if (!change) return
    startTransition(async () => {
      const save = change === 'deactivate' ? deactivateAccount : reactivateAccount
      const result = await send(() => save(account.id))
      if (!result.success) {
        setError(getMessage(result.error))
        return
      }
      setChange(null)
      onSaved(`${texts[change].done} ${name}`)
    })
  }

  return (
    <div className="flex flex-wrap gap-3">
      <ButtonLink
        href={`/admin/accounts/${account.id}/edit`}
        variant="secondary"
        label={`${texts.edit.open}: ${name}`}
      >
        {texts.edit.open}
      </ButtonLink>
      {!(account.active && isOwn) && (
        <Button variant="secondary" aria-label={`${texts[possible].open}: ${name}`} onClick={open}>
          {texts[possible].open}
        </Button>
      )}
      {change && (
        <ConfirmDialog
          open
          title={`${texts[change].title} ${name}`}
          description={texts[change].text}
          confirmLabel={texts[change].open}
          danger={change === 'deactivate'}
          pending={pending}
          error={error}
          onConfirm={confirm}
          onClose={() => setChange(null)}
        />
      )}
    </div>
  )
}
