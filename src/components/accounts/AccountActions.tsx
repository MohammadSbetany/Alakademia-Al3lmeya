'use client'

import { unstable_rethrow } from 'next/navigation'
import { useState, useTransition } from 'react'
import { deactivateAccount, reactivateAccount } from '@/app/actions/account-management'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { Account, AccountResult } from '@/lib/accounts'
import { getMessage, messages } from '@/lib/i18n'

const texts = messages.accounts
const ACTIONS = { deactivate: deactivateAccount, reactivate: reactivateAccount }

type Change = keyof typeof ACTIONS
type Props = {
  account: Account
  /** Nobody can deactivate their own account */
  isOwn: boolean
  onSaved: (message: string) => void
}

/** The buttons of one account. Nothing is sent before admin confirms it in the dialog. */
export function AccountActions({ account, isOwn, onSaved }: Props) {
  const [change, setChange] = useState<Change | null>(null)
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()

  function open(next: Change) {
    setError(undefined)
    setChange(next)
  }

  function confirm() {
    if (!change) return
    startTransition(async () => {
      const result = await send(() => ACTIONS[change](account.id))
      if (!result.success) {
        setError(getMessage(result.error))
        return
      }
      setChange(null)
      onSaved(`${texts[change].done} ${account.fullName}`)
    })
  }

  const button = (name: Change) => (
    <Button variant="secondary" aria-label={`${texts[name].open}: ${account.fullName}`} onClick={() => open(name)}>
      {texts[name].open}
    </Button>
  )

  return (
    <div className="flex flex-wrap gap-3">
      <ButtonLink
        href={`/admin/accounts/${account.id}/edit`}
        variant="secondary"
        label={`${texts.edit.open}: ${account.fullName}`}
      >
        {texts.edit.open}
      </ButtonLink>
      {account.active ? !isOwn && button('deactivate') : button('reactivate')}
      {change && (
        <ConfirmDialog
          open
          title={`${texts[change].title} ${account.fullName}`}
          description={texts[change].text}
          confirmLabel={texts[change].open}
          danger={change !== 'reactivate'}
          pending={pending}
          error={error}
          onConfirm={confirm}
          onClose={() => setChange(null)}
        />
      )}
    </div>
  )
}

// Without a connection there is no answer. The dialog stays open, so admin can try again.
async function send<T>(action: () => Promise<AccountResult<T>>): Promise<AccountResult<T>> {
  try {
    return await action()
  } catch (error) {
    unstable_rethrow(error) // A redirect, for example to the login page
    return { success: false, error: 'auth.busy' }
  }
}
